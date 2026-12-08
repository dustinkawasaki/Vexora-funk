# VEXORA AI

Standalone local-first AI service package. This is the first architecture/bootstrap slice, not a deployed service.

## Architecture
- Ollama runs the locally hosted model.
- FastAPI exposes a small authenticated API.
- VEXORA Bot and VEXORA Security use separate API keys and separate client identities.
- Each client receives its own system policy. No cross-project data store, tools, or credentials are shared.
- This service currently answers text questions only. It cannot access cameras, sensors, Discord, or medical devices until separately reviewed adapters are built and explicitly authorized.

## Start on a computer/server
1. Copy `.env.example` to `.env` and set two long, random, different API keys.
2. Run `docker compose up -d --build`.
3. Pull the model once: `docker compose exec ollama ollama pull qwen2.5:3b`.
4. Check `http://localhost:8000/health`.
5. Keep port 8000 private. Put a TLS reverse proxy and firewall in front before remote use.

The initial model is configurable via `OLLAMA_MODEL`. Hardware requirements depend on the selected model and quantization. A small model is a starting point, not equivalent to a premium hosted model.

## API
POST `/v1/chat` with JSON `{"message":"..." }`, and headers:
- `X-Vexora-Client: bot` + `X-Vexora-API-Key: <BOT_API_KEY>`
- or `X-Vexora-Client: security` + `X-Vexora-API-Key: <SECURITY_API_KEY>`

Never put either key in browser JavaScript, GitHub Pages, Discord messages, or a public repository.

## Safety and limitations
- The API has no arbitrary tool execution and no camera-control endpoint.
- Security and medical responses are informational. It is not a medical device and does not diagnose or replace emergency services.
- Device/camera inspection requires dedicated adapters, device ownership/authorization, audit logs, and confirmation for control actions.
- Local hosting removes a third-party per-token quota, but not hardware, electricity, storage, throughput, or model capability limits.
- Do not expose Ollama's port 11434 publicly.
