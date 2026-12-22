/** Languages subtitles can be translated into (codes as YouTube Studio has them). */
export const SUBTITLE_LANGS: Record<string, { vi: string; en: string }> = {
  en: { vi: "Anh", en: "English" }, "zh-Hans": { vi: "Trung giản thể", en: "Simplified Chinese" }, "zh-Hant": { vi: "Trung phồn thể", en: "Traditional Chinese" },
  ja: { vi: "Nhật", en: "Japanese" }, ko: { vi: "Hàn", en: "Korean" }, th: { vi: "Thái", en: "Thai" }, id: { vi: "Indonesia", en: "Indonesian" },
  hi: { vi: "Hindi (Ấn Độ)", en: "Hindi" }, es: { vi: "Tây Ban Nha", en: "Spanish" }, pt: { vi: "Bồ Đào Nha", en: "Portuguese" },
  fr: { vi: "Pháp", en: "French" }, de: { vi: "Đức", en: "German" }, ru: { vi: "Nga", en: "Russian" },
};
export const isSubtitleLang = (value: unknown): value is string => typeof value === "string" && Object.hasOwn(SUBTITLE_LANGS, value);
export const langName = (code: string) => `tiếng ${SUBTITLE_LANGS[code]?.vi ?? code}`;
/** site_settings key holding a project's lines in one language. */
export const subtitleKey = (projectId: string, lang: string) => `subs_${lang}:${projectId}`;

/** The owner's fixed choice (user_settings.subtitle_plan). */
export interface SubtitlePlan { langs: string[]; worker: string; auto: boolean; savedAt: string }
export function readSubtitlePlan(stored: string | null | undefined): SubtitlePlan {
  let raw: Partial<SubtitlePlan> = {};
  try { raw = (JSON.parse(stored || "{}") ?? {}) as Partial<SubtitlePlan>; } catch { raw = {}; }
  return {
    langs: [...new Set((Array.isArray(raw.langs) ? raw.langs : []).filter(isSubtitleLang))],
    worker: raw.worker === "gemini" || /^agent:agt_[A-Za-z0-9_]+$/.test(String(raw.worker)) ? String(raw.worker) : "Muse",
    auto: raw.auto !== false,
    savedAt: typeof raw.savedAt === "string" ? raw.savedAt : "",
  };
}
