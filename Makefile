.DEFAULT_GOAL := help
.PHONY: help install dev preview check test test-web test-go build build-web run

ifeq ($(OS),Windows_NT)
SHELL := cmd.exe
.SHELLFLAGS := /d /s /c
WEB := call scripts\studio.cmd
else
WEB := npm --prefix apps/vue run
endif


help:
	@echo make install dev check test build run

install:
ifeq ($(OS),Windows_NT)
	call scripts\studio.cmd install
else
	npm --prefix apps/vue ci
endif

dev preview check:
	$(WEB) $@

test: test-web test-go
test-web:
	$(WEB) test

test-go:
ifeq ($(OS),Windows_NT)
	call scripts\studio.cmd test-go
else
	go -C apps/go test ./...
	go -C apps/go vet ./...
endif

build: build-web
build-web:
	$(WEB) build

run: build
ifeq ($(OS),Windows_NT)
	$(WEB) web
else
	$(WEB) preview -- --port 4317 --strictPort
endif
