// Keep detection and replacement local to the draft. Consume the whole PEM
// block (including truncated pastes), not just its header.
const privateKey = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----|$)/gi;
const token = /\b(?:Bearer\s+[a-z0-9._~+\/-]{8,}=*|sk-[a-z0-9_-]{16,}|gh[pousr]_[a-z0-9]{20,}|AKIA[A-Z0-9]{16})/gi;
const assignment = /\b(?:password|api[_-]?key|access[_-]?token|client[_-]?secret)["']?\s*[:=]\s*(?:"(?:\\.|[^"\\])*(?:"|$)|'(?:\\.|[^'\\])*(?:'|$)|[^\s"',}]+)/gi;

export function maskDraft(text) {
  return text
    .replace(privateKey, "[masked]")
    .replace(token, "[masked]")
    .replace(assignment, "[masked]");
}
