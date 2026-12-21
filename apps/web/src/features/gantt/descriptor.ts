/** UI descriptor for the gantt kind. Its preview, dialogs and inspectors are the default view, so they ship in the main chunk. */
export const ganttDescriptor = {
  preview: "eager",
  dialogs: "eager",
  inspector: "eager",
} as const;
