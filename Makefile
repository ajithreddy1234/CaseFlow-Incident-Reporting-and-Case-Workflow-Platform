.PHONY: start stop logs seed test-backend test-frontend build backup
start:
	bash scripts/dev.sh
stop:
	docker compose down
logs:
	docker compose logs -f --tail=100
seed:
	docker compose exec api python manage.py seed_demo
test-backend:
	cd backend && DJANGO_DEBUG=true python -m pytest --cov=cases --cov-report=term-missing
test-frontend:
	cd frontend && npm test
build:
	cd frontend && npm run build
backup:
	bash scripts/backup.sh
