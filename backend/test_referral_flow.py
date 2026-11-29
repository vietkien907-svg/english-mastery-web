import sys
import os
import unittest
from fastapi.testclient import TestClient

backend_dir = os.path.dirname(os.path.abspath(__file__))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from main import app
from database import get_db, Base, engine
import models
import referral_service

client = TestClient(app)


class TestPermanentFixedReferralFlow(unittest.TestCase):
    def setUp(self):
        Base.metadata.create_all(bind=engine)
        referral_service.reset_rate_limiter()
        db = next(get_db())
        referral_service.set_fixed_code(db, "NGUYENVU265")
        for email in [
            "student_no_ref@example.com",
            "student_wrong_ref@example.com",
            "student_fixed_1@example.com",
            "student_fixed_2@example.com",
        ]:
            u = db.query(models.User).filter(models.User.email == email).first()
            if u:
                db.query(models.UserSession).filter(models.UserSession.user_id == u.id).delete()
                db.delete(u)
        db.commit()

    def tearDown(self):
        db = next(get_db())
        referral_service.set_fixed_code(db, "NGUYENVU265")
        for email in [
            "student_no_ref@example.com",
            "student_wrong_ref@example.com",
            "student_fixed_1@example.com",
            "student_fixed_2@example.com",
        ]:
            u = db.query(models.User).filter(models.User.email == email).first()
            if u:
                db.query(models.UserSession).filter(models.UserSession.user_id == u.id).delete()
                db.delete(u)
        db.commit()

    def test_01_fixed_code_validation_and_wrong_code_rejected(self):
        db = next(get_db())
        active = referral_service.ensure_active_code(db)
        self.assertEqual(active.code, "NGUYENVU265")

        res_bad = client.get("/api/auth/validate-referral?code=WRONG_CODE_999")
        self.assertEqual(res_bad.status_code, 200)
        self.assertFalse(res_bad.json()["valid"])

        # Spaced mobile copy-paste of fixed code is still valid
        res_ok = client.get("/api/auth/validate-referral?code=NGUYEN%20VU%20265")
        self.assertEqual(res_ok.status_code, 200)
        self.assertTrue(res_ok.json()["valid"])
        self.assertTrue(res_ok.json()["permanent"])
        self.assertEqual(res_ok.json()["referrer_name"], "Tô Nguyên Vũ")

    def test_02_code_does_not_rotate_or_burn_across_multiple_registrations(self):
        db = next(get_db())
        code_1 = referral_service.ensure_active_code(db).code

        # First student registers with code_1 -> SUCCEEDS
        res1 = client.post(
            "/api/auth/register",
            json={
                "email": "student_fixed_1@example.com",
                "password": "password123",
                "full_name": "Học Viên 1",
                "referral_code": code_1,
            },
        )
        self.assertEqual(res1.status_code, 200)
        self.assertTrue(res1.json()["success"])
        self.assertEqual(res1.json()["user"]["referred_by"], "tonguyenvu@265.com")

        # Second student registers with the SAME code_1 -> ALSO SUCCEEDS (no rotation!)
        res2 = client.post(
            "/api/auth/register",
            json={
                "email": "student_fixed_2@example.com",
                "password": "password123",
                "full_name": "Học Viên 2",
                "referral_code": code_1,
            },
        )
        self.assertEqual(res2.status_code, 200)
        self.assertTrue(res2.json()["success"])
        self.assertEqual(referral_service.ensure_active_code(db).code, code_1)

    def test_03_host_can_manually_set_custom_fixed_code_and_rate_limit_works(self):
        login_res = client.post(
            "/api/auth/login",
            json={"email": "tonguyenvu@265.com", "password": "VuAdmin@265"},
        )
        self.assertEqual(login_res.status_code, 200)
        token = login_res.json()["token"]

        put_res = client.put(
            "/api/auth/referral-code",
            json={"referral_code": "VU-FIXED-2026"},
            headers={"Authorization": f"Bearer {token}"},
        )
        self.assertEqual(put_res.status_code, 200)
        self.assertEqual(put_res.json()["referral_code"], "VU-FIXED-2026")
        self.assertTrue(put_res.json()["permanent"])

        # Restore default fixed code cleanly
        client.put(
            "/api/auth/referral-code",
            json={"referral_code": "NGUYENVU265"},
            headers={"Authorization": f"Bearer {token}"},
        )

        # Brute-force limiter locks after 5 wrong attempts
        referral_service.reset_rate_limiter()
        for i in range(5):
            r = client.get(f"/api/auth/validate-referral?code=WRONG{i}")
            self.assertEqual(r.status_code, 200)
            self.assertFalse(r.json()["valid"])
        r6 = client.get("/api/auth/validate-referral?code=WRONG6")
        self.assertEqual(r6.status_code, 429)

    def test_04_hmac_session_survives_render_container_restart(self):
        login_res = client.post(
            "/api/auth/login",
            json={"email": "tonguyenvu@265.com", "password": "VuAdmin@265"},
        )
        self.assertEqual(login_res.status_code, 200)
        token = login_res.json()["token"]
        self.assertTrue(token.startswith("emhs1."))

        ref_res = client.get("/api/auth/referral-code", headers={"Authorization": f"Bearer {token}"})
        self.assertEqual(ref_res.status_code, 200)
        self.assertEqual(ref_res.json()["referral_code"], "NGUYENVU265")
        self.assertTrue(ref_res.json()["permanent"])


if __name__ == "__main__":
    unittest.main()
