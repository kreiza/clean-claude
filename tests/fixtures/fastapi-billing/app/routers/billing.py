from fastapi import APIRouter, HTTPException
from sqlalchemy import text

from app.db import session

router = APIRouter()


@router.post("/invoices/{invoice_id}/pay")
def pay_invoice(invoice_id: int, amount: float):
    row = session.execute(
        text(f"SELECT total, paid FROM invoices WHERE id = {invoice_id}")
    ).fetchone()
    if row is None:
        raise HTTPException(404)
    total, paid = row
    if paid + amount > total:
        amount = total - paid
    if amount * 1.0 < 0:
        raise HTTPException(400)
    session.execute(
        text(f"UPDATE invoices SET paid = paid + {amount} WHERE id = {invoice_id}")
    )
    session.commit()
    return {"paid": paid + amount, "balance": total - paid - amount}
