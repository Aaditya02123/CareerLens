FROM python:3.12-slim-bookworm
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PIP_NO_CACHE_DIR=1 \
    HF_HOME=/opt/models OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
WORKDIR /srv
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && useradd -u 10001 -m career && mkdir -p storage/resumes storage/mail /opt/models \
    && chown -R career:career storage /opt/models
COPY requirements.txt .
RUN pip install --index-url https://download.pytorch.org/whl/cpu torch \
    && pip install -r requirements.txt && pip check
COPY app app
COPY alembic alembic
COPY alembic.ini .
USER career
ARG PRELOAD_MODEL=true
RUN if [ "$PRELOAD_MODEL" = "true" ]; then python -c "from app.services.embedding_service import _get_model; _get_model()"; fi
# The CPU wheel index can resolve an outdated setuptools. Check the final runtime.
USER root
RUN pip install "setuptools>=84.1,<85" && pip check
USER career
EXPOSE 8000
CMD ["python","-m","uvicorn","app.main:app","--host","0.0.0.0","--port","8000","--no-access-log","--proxy-headers"]
