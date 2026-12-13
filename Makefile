.DEFAULT_GOAL := help

.PHONY: help install dev dev-desktop preview check test test-web test-go test-desktop build build-web build-desktop build-windows build-macos run

ifeq ($(OS),Windows_NT)
SHELL := cmd.exe
.SHELLFLAGS := /d /s /c
PLATFORM := Windows
WEB := call scripts\studio.cmd
else
PLATFORM := $(shell uname -s)
WEB := npm --prefix apps/vue run
endif

help:
	@echo make install       Install web dependencies
	@echo make dev           Start the browser studio
	@echo make dev-desktop   Start Windows desktop with hot reload
	@echo make preview       Serve the existing web build
	@echo make check         Check TypeScript types
	@echo make test          Run web and Go tests
	@echo make test-desktop  Run Go tests with desktop build tags
	@echo make build         Build for the current platform
	@echo make build-web     Build the browser studio in apps/vue/dist
	@echo make build-desktop Build the native desktop app
	@echo make build-windows Build build/Plottery.exe on Windows
	@echo make build-macos   Build build/Plottery.app on macOS
	@echo make run           Open the existing native desktop build

dev:
	$(WEB) dev

preview:
	$(WEB) preview

check:
	$(WEB) check

test: test-web test-go

test-web:
	$(WEB) test

build-web:
	$(WEB) build

ifeq ($(PLATFORM),Windows)
install:
	call scripts\studio.cmd install

test-go:
	call scripts\build-desktop.cmd test

test-desktop:
	call scripts\build-desktop.cmd test-desktop

build: build-desktop
build-desktop: build-windows

build-windows:
	call scripts\build-desktop.cmd

dev-desktop:
	call scripts\build-desktop.cmd dev

run:
	@start "" "build\Plottery.exe"

build-macos:
	@echo Build Plottery.app on macOS.
	@exit 1
else
install:
	npm --prefix apps/vue ci

test-go:
	go -C apps/go test ./...

build-windows dev-desktop:
	@echo This target requires Windows.
	@exit 1

build-macos:
	sh scripts/build-macos.sh

ifeq ($(PLATFORM),Darwin)
build: build-desktop
build-desktop: build-macos

# The macOS build script runs the tagged Go tests with its embedded assets.
test-desktop: build-macos

run:
	open build/Plottery.app
else
build: build-web

build-desktop test-desktop run:
	@echo The desktop app is built on Windows or macOS.
	@exit 1
endif
endif
