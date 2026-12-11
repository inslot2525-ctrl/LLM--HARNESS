from fastapi import APIRouter

from app.models.schemas import CertificateRequest, SafetyCertificate
from app.services.certificate_generator import generate_certificate

router = APIRouter()


@router.post("/certificate", response_model=SafetyCertificate)
async def certificate(request: CertificateRequest):
    return await generate_certificate(request)
