// How a text is to be set, as the upload dialog asks for it.

import { START } from "@/engine/type/styles.ts";
import type { TextChoice } from "@/engine/types.ts";

/** Only what differs from how a style comes. */
export const tidy = (choice: TextChoice): TextChoice =>
  Object.fromEntries(
    Object.entries(choice).filter(
      ([k, v]) => v !== undefined && v !== START[k as keyof typeof START] && !(k === "easy" && !v),
    ),
  );

/** Another style, or none: then each text gets what suits it. The sizes stay, and the rest is as the style has it. */
export const restyled = ({ size, lead, wide }: TextChoice, style: string | undefined) =>
  tidy({ style, size, lead, wide });

/** What the picture of a style shows. */
export const sampleChoice = (choice: TextChoice, style: string | undefined) =>
  style === choice.style ? tidy(choice) : restyled(choice, style);
