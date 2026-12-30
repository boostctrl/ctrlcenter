// The fonts an admin uploaded (#825): each one's id, which is its file's name
// in uploads/ too, the name it's shown by, and the weights it's drawn in, as
// the upload read them from the file (lib/woff2.ts).
import { z } from "zod";
import { FONT_IDS, MAX_FONT_NAME, UPLOADED_FONT_ID, isFontId, type FontId, type UploadedFontId } from "../fonts";
import { writtenAs } from "./shared";

export { MAX_FONT_NAME };
// How many can be uploaded. A backup may bring more: an import adds its fonts
// to the ones here, and what's here then has to go in the next backup.
export const MAX_UPLOADED_FONTS = 20;
const MAX_IMPORTED_FONTS = 200;

// A font chosen anywhere: one of the bundled, or an uploaded one's id,
// whether or not that font is still here (lib/fonts.ts isFontId). Refused
// with the bundled ones' names, as an enum of them would be: the Overview
// lists them for a typo in config.yaml.
export const fontIdSchema = z.custom<FontId>().superRefine((value, ctx) => {
  if (!isFontId(value)) ctx.addIssue({ code: "invalid_value", values: [...FONT_IDS], input: value });
}).register(writtenAs, { as: z.union([z.enum(FONT_IDS), z.string().regex(UPLOADED_FONT_ID)]) });

export const fontNameSchema = z
  .string()
  .trim()
  .min(1, "Give the font a name")
  .max(MAX_FONT_NAME, `A font's name can be at most ${MAX_FONT_NAME} characters`);

const weight = z.number().int().min(1).max(1000);

export const uploadedFontSchema = z.object({
  id: z.string().regex(UPLOADED_FONT_ID, "Not an uploaded font's id") as unknown as z.ZodType<UploadedFontId>,
  name: fontNameSchema,
  // The weight it's drawn in, or, for a variable font, the lightest and the
  // heaviest.
  weight: weight.catch(400).default(400),
  weightMax: weight.optional().catch(undefined),
});

export type UploadedFontConfig = z.infer<typeof uploadedFontSchema>;

// Stored leniently, as the groups are: a row that won't parse is dropped, and
// a repeated id keeps its first.
export const uploadedFontsSchema = z
  .array(z.unknown())
  .catch([])
  .default([])
  .transform((rows): UploadedFontConfig[] => {
    const out: UploadedFontConfig[] = [];
    for (const row of rows) {
      const parsed = uploadedFontSchema.safeParse(row);
      if (parsed.success && !out.some((f) => f.id === parsed.data.id)) out.push(parsed.data);
    }
    return out;
  })
  .register(writtenAs, { as: z.array(uploadedFontSchema) });

// The list as an imported file must have it.
export const uploadedFontsUpdateSchema = z
  .array(uploadedFontSchema)
  .max(MAX_IMPORTED_FONTS)
  .superRefine((list, ctx) => {
    const ids = new Set<string>();
    list.forEach((f, i) => {
      if (ids.has(f.id)) ctx.addIssue({ code: "custom", message: "Duplicate font id", path: [i, "id"] });
      ids.add(f.id);
    });
  });
