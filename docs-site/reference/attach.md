# File Attachments (`--attach`) — Reference

Attach files to a task so H2 can process them as part of its response. Supported types include PDF, images, text, code, and more.

> Part of `cofounder send`. See [`cofounder send`](/reference/send) for the full command reference.

---

## Synopsis

```bash
cofounder send "<task>" --attach <path> [<path> ...]
```

---

## Examples

```bash
# Single file
cofounder send "Review this report" --attach ./report.pdf

# Multiple files
cofounder send "Compare these charts" --attach chart1.png chart2.png

# Code review
cofounder send "Review this module for bugs" --attach src/index.ts

# Combined with --wait
cofounder send "Describe this image" --attach diagram.webp --wait

# Combined with --sync
cofounder send "Run benchmarks" --sync ./project --attach ./project/results.json --wait
```

---

## File size limits

| Limit | Size | Behavior |
|-------|------|----------|
| Soft cap | 10 MB/file | Warning shown, send continues |
| Hard cap | 50 MB/file | Error — send aborted |
| Total | ~50 MB/task | Practical transport limit |

For large files, compress or split before attaching. Use `--sync` to push entire directories.

---

## Supported types

### Multimodal (injected via message API)

| Extension | MIME type |
|-----------|-----------|
| `.pdf` | `application/pdf` |
| `.png` | `image/png` |
| `.jpg` / `.jpeg` | `image/jpeg` |
| `.webp` | `image/webp` |
| `.gif` | `image/gif` |

### Text / Code (injected as fenced code blocks)

| Extension | MIME type |
|-----------|-----------|
| `.txt` | `text/plain` |
| `.md` / `.markdown` | `text/markdown` |
| `.json` | `application/json` |
| `.jsonl` | `application/x-ndjson` |
| `.csv` | `text/csv` |
| `.yaml` / `.yml` | `application/yaml` |
| `.toml` | `application/toml` |
| `.ts` / `.tsx` | `text/x-typescript` |
| `.js` / `.mjs` | `text/javascript` |
| `.py` | `text/x-python` |
| `.sh` / `.bash` / `.zsh` | `application/x-sh` |
| `.go` | `text/x-go` |
| `.rs` | `text/x-rustsrc` |
| `.sql` | `application/sql` |
| `.html` | `text/html` |
| `.css` | `text/css` |

Unknown extensions are passed as `application/octet-stream`.

---

## Protocol

Attachments are embedded in `CofounderTaskMessage.payload.attachments[]`:

```typescript
interface AttachmentPayload {
  filename: string;
  mime_type: string;
  size_bytes: number;
  data: string; // base64-encoded
}
```

H2 decodes with `decodeAttachment()` from `@cofounder/core`:
- Multimodal types (PDF, images) → injected via provider's multimodal message API
- Text/code types → injected as fenced code blocks in the prompt

---

## H2 integration

```typescript
import { decodeAttachment, isMultimodalType } from "@cofounder/core";

for (const att of message.payload.attachments) {
  const buffer = decodeAttachment(att);
  if (isMultimodalType(att.mime_type)) {
    // Inject as multimodal content (image/pdf)
  } else {
    // Inject as fenced code block
    const text = buffer.toString("utf-8");
  }
}
```

---

## See also

- [`cofounder send`](/reference/send) — full send command reference
- [`cofounder sync`](/reference/sync) — push entire directories to H2
