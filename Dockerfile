FROM python:3.13-slim
RUN pip install --no-cache-dir uv==0.9.7
WORKDIR /app
ENV PATH=/app/.venv/bin:$PATH
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev
COPY agent agent
COPY backend backend
