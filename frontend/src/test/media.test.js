import { describe, expect, it } from "vitest";
import { CAPTION_MAX, MEDIA, PER_KIND, TEXT_MAX, kindOf, mimeOf } from "../lib/media.js";
import { REPORT_REASONS } from "../lib/reports.js";
import { CAPTION_MAX as API_CAPTION_MAX, MEDIA_PER_KIND, MEDIA_RULES, REPORT_REASONS as API_REASONS, REVIEW_TEXT_MAX } from "../../../backend/lib/validation.js";

describe("media limits mirror the backend", () => {
  it("has the same kinds, types and sizes", () => {
    expect(Object.keys(MEDIA).sort()).toEqual(Object.keys(MEDIA_RULES).sort());
    for (const kind of Object.keys(MEDIA)) {
      expect([...MEDIA[kind].types].sort()).toEqual([...MEDIA_RULES[kind].types].sort());
      expect(MEDIA[kind].maxMB * 1024 * 1024).toBe(MEDIA_RULES[kind].maxBytes);
    }
  });
  it("has the same text limits", () => {
    expect(PER_KIND).toBe(MEDIA_PER_KIND);
    expect(TEXT_MAX).toBe(REVIEW_TEXT_MAX);
    expect(CAPTION_MAX).toBe(API_CAPTION_MAX);
  });
});

describe("file kinds", () => {
  const file = (name, type = "") => ({ name, type });
  it("uses the browser's type, then the extension", () => {
    expect(kindOf(file("a.jpg", "image/jpeg"))).toBe("images");
    expect(kindOf(file("voice.m4a"))).toBe("audios");
    expect(mimeOf(file("x.ogg", "audio/ogg; codecs=opus"))).toBe("audio/ogg");
    expect(kindOf(file("clip.MOV"))).toBe("videos");
  });
  it("refuses unsupported files", () => {
    expect(kindOf(file("logo.svg", "image/svg+xml"))).toBeNull();
    expect(kindOf(file("notes.pdf", "application/pdf"))).toBeNull();
  });
});

describe("report reasons mirror the backend", () => {
  it("has the same reasons and wording", () => {
    expect(REPORT_REASONS).toEqual(API_REASONS);
  });
});
