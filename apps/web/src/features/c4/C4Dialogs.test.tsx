// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";

import { parseC4 } from "../../c4-source";
import { AddC4BoundaryDialog, AddC4ElementDialog, AddC4RelationshipDialog } from "./C4Dialogs";

afterEach(cleanup);

const SOURCE = `@startuml
!include <C4/C4_Container>
Person(user, "User")
System_Boundary(shop, "Shop") {
  Container(web, "Web", "React")
  Container(api, "API", "Java")
}
Rel(user, web, "Uses")
@enduml`;
const BARE = '@startuml\nPerson(user, "User")\n@enduml';
const document = parseC4(SOURCE);
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("AddC4ElementDialog", () => {
  const setup = (options: { source?: string; result?: string } = {}) => {
    const source = options.source ?? SOURCE;
    const onAdd = vi.fn((..._args: unknown[]) => options.result);
    const onClose = vi.fn();
    render(
      <AddC4ElementDialog
        initialKind="container"
        source={source}
        document={parseC4(source)}
        onAdd={onAdd}
        onClose={onClose}
      />,
    );
    return { onAdd, onClose };
  };

  it("is a named dialog titled after the chosen kind", () => {
    setup();
    expect(screen.getByRole("dialog", { name: "Add C4 element" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Add container" })).toBeInTheDocument();
    type("Type", "person");
    expect(screen.getByRole("heading", { name: "Add person" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Technology")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Storage")).not.toBeInTheDocument();
  });

  it("suggests an alias from the label until the alias is edited by hand", () => {
    setup();
    type("Label", "Order Service");
    const alias = screen.getByLabelText("Alias") as HTMLInputElement;
    expect(alias.value).not.toBe("");
    const suggested = alias.value;
    type("Alias", "orders");
    type("Label", "Something else");
    expect(alias).toHaveValue("orders");
    expect(suggested).not.toBe("orders");
  });

  it("submits the macro, trimmed optional fields, parent and include choice", () => {
    const { onAdd } = setup();
    type("Label", "Database");
    type("Alias", " db ");
    type("Technology", " SQL ");
    type("Description", "");
    type("Storage", "database");
    fireEvent.click(screen.getByLabelText("External"));
    type("Place in", "shop");
    fireEvent.click(screen.getByRole("button", { name: "Add container" }));
    expect(onAdd).toHaveBeenCalledWith(
      { macro: "ContainerDb_Ext", alias: "db", label: "Database", technology: "SQL", parent: "shop" },
      { addInclude: true },
    );
  });

  it("omits technology for kinds without it", () => {
    const { onAdd } = setup();
    type("Type", "person");
    type("Label", "Admin");
    type("Description", "Runs it");
    fireEvent.click(screen.getByRole("button", { name: "Add person" }));
    expect(onAdd).toHaveBeenCalledWith(
      expect.not.objectContaining({ technology: expect.anything() }),
      expect.anything(),
    );
    expect(onAdd.mock.calls[0]![0]).toMatchObject({ macro: "Person", description: "Runs it" });
  });

  it("offers a missing include and passes the choice on", () => {
    const { onAdd } = setup({ source: BARE });
    const offer = screen.getByRole("checkbox", { name: /needs it/ });
    expect(offer).toBeChecked();
    fireEvent.click(offer);
    type("Label", "Web");
    fireEvent.click(screen.getByRole("button", { name: "Add container" }));
    expect(onAdd.mock.calls[0]![1]).toEqual({ addInclude: false });
  });

  it("does not offer an include the source already has", () => {
    setup();
    expect(screen.queryByRole("checkbox", { name: /needs it/ })).not.toBeInTheDocument();
  });

  it("shows why an add was refused", () => {
    setup({ result: "Alias already used" });
    type("Label", "Web");
    fireEvent.click(screen.getByRole("button", { name: "Add container" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Alias already used");
  });

  it("closes with Cancel and a backdrop press only", () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(screen.getByRole("dialog"));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(globalThis.document.querySelector(".modal-backdrop")!);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe("AddC4BoundaryDialog", () => {
  const setup = (macro: "System_Boundary" | "Deployment_Node" = "System_Boundary", result?: string) => {
    const onAdd = vi.fn((..._args: unknown[]) => result);
    const onClose = vi.fn();
    render(
      <AddC4BoundaryDialog initialMacro={macro} source={BARE} document={document} onAdd={onAdd} onClose={onClose} />,
    );
    return { onAdd, onClose };
  };

  it("titles itself after the chosen kind and shows Type only where it applies", () => {
    setup("System_Boundary");
    expect(screen.getByRole("dialog", { name: "Add C4 boundary" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Add system boundary" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Type")).not.toBeInTheDocument();
    type("Kind", "Deployment_Node");
    expect(screen.getByRole("heading", { name: "Add deployment node" })).toBeInTheDocument();
    expect(screen.getByLabelText("Type")).toBeInTheDocument();
  });

  it("submits a boundary with its optional type and parent", () => {
    const { onAdd } = setup("Deployment_Node");
    type("Label", "Server");
    type("Type", "Linux");
    type("Description", "Prod");
    type("Place in", "shop");
    fireEvent.click(screen.getByRole("button", { name: "Add deployment node" }));
    expect(onAdd).toHaveBeenCalledWith(
      {
        macro: "Deployment_Node",
        alias: expect.any(String),
        label: "Server",
        technology: "Linux",
        description: "Prod",
        parent: "shop",
      },
      { addInclude: true },
    );
  });

  it("reports a refusal and keeps the alias hand-edited", () => {
    const { onAdd } = setup("System_Boundary", "Nope");
    type("Alias", "mine");
    type("Label", "Whatever");
    fireEvent.click(screen.getByRole("button", { name: "Add system boundary" }));
    expect(onAdd.mock.calls[0]![0]).toMatchObject({ alias: "mine" });
    expect(screen.getByRole("alert")).toHaveTextContent("Nope");
  });

  it("closes with Cancel", () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("AddC4RelationshipDialog", () => {
  const setup = (source = SOURCE, result?: string) => {
    const onAdd = vi.fn((..._args: unknown[]) => result);
    const onClose = vi.fn();
    render(<AddC4RelationshipDialog source={source} document={parseC4(source)} onAdd={onAdd} onClose={onClose} />);
    return { onAdd, onClose };
  };

  it("defaults to the first two connectable elements and never lists boundaries", () => {
    setup();
    expect(screen.getByRole("dialog", { name: "Add C4 relationship" })).toBeInTheDocument();
    expect(screen.getByLabelText("From")).toHaveValue("user");
    expect(screen.getByLabelText("To")).toHaveValue("web");
    expect(screen.queryByRole("option", { name: "Shop" })).not.toBeInTheDocument();
  });

  it("submits the relationship with a trimmed technology", () => {
    const { onAdd } = setup();
    type("To", "api");
    type("Label", "Calls");
    type("Technology", " HTTPS ");
    fireEvent.click(screen.getByRole("button", { name: "Add relationship" }));
    expect(onAdd).toHaveBeenCalledWith(
      { macro: "Rel", from: "user", to: "api", label: "Calls", technology: "HTTPS" },
      { addInclude: true },
    );
  });

  it("switches macro for direction and both ways", () => {
    const { onAdd } = setup();
    type("Label", "Uses");
    type("Direction", "right");
    fireEvent.click(screen.getByLabelText("Both ways"));
    fireEvent.click(screen.getByRole("button", { name: "Add relationship" }));
    const { macro } = onAdd.mock.calls[0]![0] as { macro: string };
    expect(macro).toMatch(/^BiRel/);
    expect(macro).toMatch(/_R$/);
  });

  it("resets an unavailable direction when switching to both ways", () => {
    setup();
    const directions = [...(screen.getByLabelText("Direction") as HTMLSelectElement).options].map((o) => o.value);
    expect(directions).toContain("auto");
    fireEvent.click(screen.getByLabelText("Both ways"));
    const both = [...(screen.getByLabelText("Direction") as HTMLSelectElement).options].map((o) => o.value);
    expect(both.length).toBeLessThanOrEqual(directions.length);
    expect(screen.getByLabelText("Direction")).toHaveValue("auto");
  });

  it("offers the include the macro needs and shows refusals", () => {
    const { onAdd } = setup('@startuml\nPerson(a, "A")\nPerson(b, "B")\n@enduml', "Cannot add");
    expect(screen.getByRole("checkbox", { name: /needs it/ })).toBeInTheDocument();
    type("Label", "Knows");
    fireEvent.click(screen.getByRole("button", { name: "Add relationship" }));
    expect(onAdd).toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Cannot add");
  });

  it("disables Add when there is nothing to connect", () => {
    setup("@startuml\n@enduml");
    expect(screen.getByRole("button", { name: "Add relationship" })).toBeDisabled();
  });

  it("closes with Cancel", () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
