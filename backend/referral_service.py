import os
import re
import datetime
from fastapi import HTTPException
from sqlalchemy.orm import Session
import models

HOST_EMAIL = "tonguyenvu@265.com"
HOST_NAME = "Tô Nguyên Vũ"
DEFAULT_FIXED_CODE = os.getenv("HOST_REFERRAL_CODE", "NGUYENVU265").strip().upper() or "NGUYENVU265"
PERMANENT_EXPIRES_AT = datetime.datetime(2099, 12, 31, 23, 59, 59)

# In-memory brute-force protection: IP -> list of failed UTC timestamps
_FAILED_ATTEMPTS: dict[str, list[datetime.datetime]] = {}
MAX_FAILED_ATTEMPTS = 5
LOCKOUT_WINDOW_MINUTES = 15


def reset_rate_limiter():
    _FAILED_ATTEMPTS.clear()


def normalize_code_str(raw_code: str) -> str:
    """Strips all whitespace (including mobile copy-paste spaces) and uppercases."""
    cleaned = re.sub(r"\s+", "", str(raw_code or "")).upper()
    cleaned = re.sub(r"[‐‑‒–—−]", "-", cleaned)
    return cleaned


def _prune_attempts(ip: str, now: datetime.datetime):
    cutoff = now - datetime.timedelta(minutes=LOCKOUT_WINDOW_MINUTES)
    entries = [ts for ts in _FAILED_ATTEMPTS.get(ip, []) if ts > cutoff]
    if entries:
        _FAILED_ATTEMPTS[ip] = entries
    elif ip in _FAILED_ATTEMPTS:
        del _FAILED_ATTEMPTS[ip]


def check_ip_rate_limit(ip: str):
    if not ip or ip == "testclient_exempt":
        return
    now = datetime.datetime.utcnow()
    _prune_attempts(ip, now)
    if len(_FAILED_ATTEMPTS.get(ip, [])) >= MAX_FAILED_ATTEMPTS:
        raise HTTPException(
            status_code=429,
            detail=f"Bạn đã nhập sai mã giới thiệu quá {MAX_FAILED_ATTEMPTS} lần liên tiếp. Vui lòng thử lại sau {LOCKOUT_WINDOW_MINUTES} phút."
        )


def record_failed_attempt(ip: str):
    if not ip:
        return
    now = datetime.datetime.utcnow()
    _prune_attempts(ip, now)
    _FAILED_ATTEMPTS.setdefault(ip, []).append(now)


def clear_failed_attempts(ip: str):
    if ip and ip in _FAILED_ATTEMPTS:
        del _FAILED_ATTEMPTS[ip]


def ensure_active_code(db: Session, owner_email: str = HOST_EMAIL) -> models.ReferralCode:
    """
    Returns the host's permanent fixed referral code (never expires, never auto-rotates).
    Migrates any legacy 24h auto-rotating VU-... code to the permanent fixed code.
    """
    clean_owner = owner_email.lower()
    actives = db.query(models.ReferralCode).filter(
        models.ReferralCode.owner_email == clean_owner,
        models.ReferralCode.status == "active"
    ).order_by(models.ReferralCode.id.desc()).all()

    # Keep permanent fixed code if already configured (expires_at >= year 2090)
    for row in actives:
        if row.expires_at and row.expires_at.year >= 2090:
            owner = db.query(models.User).filter(models.User.email == clean_owner).first()
            if owner and owner.referral_code != row.code:
                owner.referral_code = row.code
                db.commit()
            return row

    # Retire any legacy 24h rotating codes cleanly
    for row in actives:
        row.status = "revoked"
    if actives:
        db.commit()

    return set_fixed_code(db, DEFAULT_FIXED_CODE, clean_owner)


def set_fixed_code(db: Session, raw_code: str, owner_email: str = HOST_EMAIL) -> models.ReferralCode:
    """Sets or updates the permanent non-rotating referral code for the host."""
    clean_owner = owner_email.lower()
    clean_code = normalize_code_str(raw_code)
    if not clean_code or len(clean_code) < 4 or len(clean_code) > 28 or not re.match(r"^[A-Z0-9_-]+$", clean_code):
        raise HTTPException(
            status_code=400,
            detail="Mã giới thiệu cố định phải từ 4–28 ký tự (chữ cái, chữ số, gạch ngang hoặc gạch dưới)."
        )

    now = datetime.datetime.utcnow()
    existing_actives = db.query(models.ReferralCode).filter(
        models.ReferralCode.owner_email == clean_owner,
        models.ReferralCode.status == "active"
    ).all()
    for r in existing_actives:
        if r.code != clean_code:
            r.status = "revoked"

    target_row = db.query(models.ReferralCode).filter(models.ReferralCode.code == clean_code).first()
    if target_row:
        target_row.owner_email = clean_owner
        target_row.status = "active"
        target_row.expires_at = PERMANENT_EXPIRES_AT
    else:
        target_row = models.ReferralCode(
            code=clean_code,
            owner_email=clean_owner,
            status="active",
            created_at=now,
            expires_at=PERMANENT_EXPIRES_AT
        )
        db.add(target_row)

    owner = db.query(models.User).filter(models.User.email == clean_owner).first()
    if owner:
        owner.referral_code = clean_code

    db.commit()
    db.refresh(target_row)
    return target_row


def validate_active_code(db: Session, raw_code: str, client_ip: str = "") -> dict:
    check_ip_rate_limit(client_ip)
    clean_code = normalize_code_str(raw_code)
    if not clean_code:
        return {"valid": False, "code": "", "message": "Vui lòng nhập mã giới thiệu từ máy chủ (Tô Nguyên Vũ)."}

    active = ensure_active_code(db, HOST_EMAIL)
    if clean_code != active.code:
        record_failed_attempt(client_ip)
        return {
            "valid": False,
            "code": clean_code,
            "message": "Mã giới thiệu không chính xác. Vui lòng liên hệ Tô Nguyên Vũ để nhận mã chuẩn."
        }

    clear_failed_attempts(client_ip)
    return {
        "valid": True,
        "code": active.code,
        "owner_email": HOST_EMAIL,
        "referrer_name": HOST_NAME,
        "expires_at": "",
        "permanent": True,
        "message": f"Mã giới thiệu hợp lệ! Người giới thiệu: {HOST_NAME}"
    }


def verify_and_record_referral_use(db: Session, raw_code: str, used_by_email: str, client_ip: str = "") -> dict:
    """
    Verifies the fixed referral code WITHOUT burning or rotating it.
    The same fixed code remains active permanently for future learners.
    """
    res = validate_active_code(db, raw_code, client_ip)
    if not res["valid"]:
        raise HTTPException(status_code=400, detail=res["message"])

    active = ensure_active_code(db, HOST_EMAIL)
    active.used_by_email = (used_by_email or "").strip().lower()
    active.used_at = datetime.datetime.utcnow()
    db.commit()

    return {
        "referral_code": active.code,
        "next_active_code": active.code,
        "owner_email": HOST_EMAIL,
        "referrer_name": HOST_NAME
    }


# Backward-compatible alias so existing router imports keep working without rotating the code
consume_code_and_rotate = verify_and_record_referral_use


def get_referral_history(db: Session, owner_email: str = HOST_EMAIL, limit: int = 10) -> list[dict]:
    """Returns recent learners who registered using the host's referral code."""
    clean_owner = owner_email.lower()
    active = ensure_active_code(db, clean_owner)
    referred_users = db.query(models.User).filter(
        models.User.referred_by == clean_owner,
        models.User.email != clean_owner,
        ~models.User.email.like("%@example.com"),
        ~models.User.email.like("%@e2etest.local")
    ).order_by(models.User.id.desc()).limit(limit).all()

    return [
        {
            "code": active.code,
            "status": "used",
            "used_by_email": u.email,
            "full_name": u.full_name or "",
            "created_at": u.created_at.isoformat() + "Z" if u.created_at else "",
            "used_at": u.created_at.isoformat() + "Z" if u.created_at else ""
        }
        for u in referred_users
    ]
