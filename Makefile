.PHONY: up down db test demo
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
