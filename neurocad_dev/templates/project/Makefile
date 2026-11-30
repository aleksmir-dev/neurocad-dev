# {{project_title}} — dev workflow
#
#   make install     — backend venv + frontend node_modules
#   make dev-back    — uvicorn --reload  (http://127.0.0.1:8000/docs)
#   make dev-front   — vite              (http://127.0.0.1:5173)
#   make test        — pytest + tsc
#   make types       — regenerate module types.ts from OpenAPI (backend must run)
#   make build       — backend wheel + frontend dist
#   make clean

SHELL := /bin/bash
BACK := back
FRONT := front

.PHONY: help install dev-back dev-front test types build clean

help:
	@grep -E '^#   ' Makefile | sed 's/^#   //'

install:
	python3 -m venv $(BACK)/.venv
	$(BACK)/.venv/bin/pip install --upgrade pip
	$(BACK)/.venv/bin/pip install -e "$(BACK)[dev]"
	cd $(FRONT) && npm install

dev-back:
	cd $(BACK) && .venv/bin/uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

dev-front:
	cd $(FRONT) && npm run dev

test:
	cd $(BACK) && .venv/bin/python -m pytest -q
	cd $(FRONT) && npm run typecheck

types:
	cd $(FRONT) && npm run gen:types

build:
	$(BACK)/.venv/bin/pip install --quiet build
	cd $(BACK) && .venv/bin/python -m build
	cd $(FRONT) && npm run build

clean:
	rm -rf $(BACK)/dist $(BACK)/build $(FRONT)/dist
	find . -name '__pycache__' -type d -prune -exec rm -rf {} +
	rm -rf $(BACK)/.pytest_cache
