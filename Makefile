.PHONY: up down db test demo tunnel dev
db:
	@docker inspect -f '{{.State.Running}}' supabase_db_fde-assignment 2>/dev/null | grep -q true || supabase db start
	supabase migration up
up: db
	@test -f .env || python3 setup_env.py
	docker compose up -d --build
demo:
	docker exec -i supabase_db_fde-assignment psql -v ON_ERROR_STOP=1 -U postgres -d postgres < docs/demo.sql
down:
	docker compose down
	supabase stop
test: db
	uv run python -m pytest -q

# Public address for phone calls. Keep it running while testing.
tunnel:
	ngrok http 8001 --traffic-policy-file ngrok-policy.yml

# Everything but the database runs on this machine and reloads on each change.
# Saving a Python file restarts the agent, which ends a call in progress.
dev: export DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres
dev: export BACKEND_URL=http://127.0.0.1:8000
dev: export AGENT_URL=http://127.0.0.1:8001
dev: db
	docker compose stop frontend agent backend
	@trap 'kill 0' INT TERM EXIT; \
	uv run uvicorn backend.main:app --port 8000 --reload --reload-dir backend & \
	uv run uvicorn agent.main:app --port 8001 --reload --reload-dir agent & \
	(cd frontend && npx next dev -H 127.0.0.1 -p 3000) & \
	wait
