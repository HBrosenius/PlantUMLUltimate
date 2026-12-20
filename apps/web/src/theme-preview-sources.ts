import { kindText } from "@plantuml-studio/review-core";
import type { DiagramKind } from "./model";

/** The small source the theme gallery renders for a kind (the text lives in the kind registry). */
export const themePreviewSource = (kind: DiagramKind): string => kindText(kind).themePreview;
