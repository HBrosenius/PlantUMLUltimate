/**
 * The board look of a Kanban diagram. The renderer adds it after the start line (which it gives the engine as
 * `@startwbs`), or after the last `!theme` above the first node; it is
 * never written to the person's file. A `<style>` of their own comes later, so it wins. Text is set dark on light
 * boxes, because the preview paper is white in both app themes.
 */
export const KANBAN_STYLE_LINES: readonly string[] = `<style>
wbsDiagram {
  LineColor transparent
  Shadowing 0
  node {
    LineColor #CBD5E1
    BackGroundColor white
    FontColor #0F172A
    RoundCorner 6
    Padding 8
    Margin 6
    MinimumWidth 170
    MaximumWidth 170
    HorizontalAlignment left
  }
  arrow { LineColor transparent }
  :depth(0) {
    LineColor transparent
    BackGroundColor white
    FontColor #0F172A
    FontSize 18
    FontStyle bold
    MaximumWidth 600
  }
  :depth(1) {
    LineColor transparent
    BackGroundColor #E2E8F0
    FontColor #0F172A
    FontStyle bold
  }
  .blocked {
    LineColor #EF4444
    BackGroundColor #FEE2E2
    FontColor #0F172A
  }
  .high {
    LineColor #F59E0B
    BackGroundColor #FEF3C7
    FontColor #0F172A
  }
  .done {
    LineColor #10B981
    BackGroundColor #D1FAE5
    FontColor #0F172A
  }
}
</style>`.split("\n");
