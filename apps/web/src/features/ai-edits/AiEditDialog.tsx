import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useDialogFocus } from "../../use-dialog-focus";
import type { DiagramKind } from "../../model";
import { getAiAssistantState, getAiKey, isAiAssistantReady, subscribeAiAssistant } from "./ai-settings";
import { instructionWithAnswers, runAiEdit, type AiEditOutcome, type AiEditPhase } from "./ai-edit-session";
import { estimateCostUsd, findAiModel, hasPrice, type AiUsage } from "./models";
import { AI_PROVIDERS } from "./providers";
import {
  defaultInstructionFor,
  hasRequestInput,
  materialOf,
  materialSizeProblem,
  selectionFromOffsets,
  type AiEditRequest,
  type AiSelection,
} from "./prompt";
import { requestAiEdit } from "./provider";
import { checkPastedReply } from "./copy-prompt";
import { CopyPromptPanel } from "./CopyPromptPanel";
import { WhatWillBeSent } from "./WhatWillBeSent";
import { MaterialField } from "./MaterialField";
import { ImageField } from "./ImageField";
import { useDraftImage } from "./use-draft-image";
import { ProposalReview } from "./ProposalReview";

type View =
  | { name: "compose" }
  | { name: "working"; phase: AiEditPhase; received: number }
  | { name: "questions"; questions: string[] }
  | { name: "failed"; message: string; problems: string[] }
  | { name: "confirm"; outcome: Extract<AiEditOutcome, { type: "proposal" }> }
  | { name: "review"; outcome: Extract<AiEditOutcome, { type: "proposal" }> };

const PHASE_TEXT: Record<AiEditPhase, string> = {
  drafting: "Drafting…",
  checking: "Checking the proposal…",
  retrying: "The first answer had problems. Asking again…",
};

function usageText(model: string, usage: AiUsage): string {
  const tokens = usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
  if (!tokens && !usage.outputTokens) return "";
  const cost = hasPrice(model) ? estimateCostUsd(model, usage) : 0;
  return `Used ${tokens} input and ${usage.outputTokens} output tokens${cost ? ` (about $${cost.toFixed(3)})` : ""}.`;
}

/**
 * Ask the AI assistant to change the selection. The dialog drives one request at a time: compose, draft,
 * check, optional questions, review, apply. Nothing is applied except through `onApply`, which is the same
 * guarded path version history uses.
 */
export function AiEditDialog({
  kind,
  source,
  selection: range,
  readOnly,
  create,
  onApply,
  onClose,
}: {
  kind: DiagramKind;
  /** The live document source. */
  source: string;
  /** Character range of the selection in `source` when the dialog opened. */
  selection?: { from: number; to: number } | undefined;
  readOnly: boolean;
  /** Drafts a new diagram into the empty starter, with the description as the instruction. */
  create?: { description: string } | undefined;
  onApply(source: string, expectedSource: string): Promise<boolean>;
  onClose(): void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | undefined>(undefined);
  const liveSource = useRef(source);
  liveSource.current = source;
  const [opened] = useState(source);
  const selection = useMemo<AiSelection | undefined>(
    () => (!create && range && range.to > range.from ? selectionFromOffsets(opened, range.from, range.to) : undefined),
    [opened, range, create],
  );
  const selectedText = useMemo(() => {
    if (!selection) return "";
    return opened
      .split("\n")
      .slice(selection.startLine - 1, selection.endLine)
      .join("\n");
  }, [opened, selection]);
  const settings = useSyncExternalStore(subscribeAiAssistant, getAiAssistantState);
  const providerLabel = AI_PROVIDERS[settings.provider].label;
  const modelLabel = findAiModel(settings.provider, settings.model)?.label ?? settings.model;

  const [view, setView] = useState<View>({ name: "compose" });
  const [instruction, setInstruction] = useState(create?.description ?? "");
  const [material, setMaterial] = useState("");
  const picture = useDraftImage();
  const [reply, setReply] = useState("");
  const [via, setVia] = useState<"provider" | "paste">("provider");
  const [answers, setAnswers] = useState<string[]>([]);
  const [usage, setUsage] = useState<AiUsage | undefined>();
  const [selectedGroups, setSelectedGroups] = useState<Set<string>>(new Set());
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  useDialogFocus(dialog, () => {
    abort.current?.abort();
    onClose();
  });
  useEffect(() => () => abort.current?.abort(), []);

  const mode = create ? "create" : "edit";
  const request: AiEditRequest = { kind, source: opened, selection, instruction, mode, material, image: picture.image };
  const keyReady = isAiAssistantReady(settings);

  const showOutcome = (outcome: AiEditOutcome) => {
    setUsage(outcome.usage);
    if (outcome.type === "cancelled") setView({ name: "compose" });
    else if (outcome.type === "questions") {
      setAnswers(outcome.questions.map(() => ""));
      setView({ name: "questions", questions: outcome.questions });
    } else if (outcome.type === "failed")
      setView({ name: "failed", message: outcome.message, problems: outcome.problems });
    else {
      setSelectedGroups(new Set());
      setApplyError("");
      setView(outcome.rewrite ? { name: "confirm", outcome } : { name: "review", outcome });
    }
  };

  /** A pasted reply goes through the same checks and review as a provider's answer. */
  const checkReply = () => {
    abort.current?.abort();
    setVia("paste");
    setConfirmed(false);
    showOutcome(
      checkPastedReply({ request: { ...request, instruction }, reply, getCurrentSource: () => liveSource.current }),
    );
  };

  const start = async (text: string, retryProblems?: readonly string[]) => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setView({ name: "working", phase: "drafting", received: 0 });
    setVia("provider");
    setConfirmed(false);
    const outcome = await runAiEdit({
      request: { ...request, instruction: text, previousProblems: retryProblems },
      provider: getAiAssistantState().provider,
      apiKey: getAiKey(),
      model: getAiAssistantState().model,
      getCurrentSource: () => liveSource.current,
      signal: controller.signal,
      onPhase: (phase) => setView((current) => (current.name === "working" ? { ...current, phase } : current)),
      onProgress: (progress) =>
        setView((current) =>
          current.name === "working" ? { ...current, received: progress.receivedCharacters } : current,
        ),
      send: requestAiEdit,
    });
    if (controller.signal.aborted && outcome.type !== "cancelled") return;
    showOutcome(outcome);
  };

  const tooMuchMaterial = Boolean(materialSizeProblem(materialOf(request)));
  const canSend = hasRequestInput(request) && !tooMuchMaterial && !picture.busy && !readOnly && keyReady;
  const working = view.name === "working";

  return (
    <div className="modal-backdrop" role="presentation">
      <div
        ref={dialog}
        className="ai-edit-dialog document-settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={create ? "Draft a diagram with AI" : "Ask AI to change the selection"}
      >
        <header>
          <h2>{create ? "Draft a diagram with AI" : "Ask AI to change the selection"}</h2>
          <p>
            Proposals are checked and shown for review. Nothing changes until you press Apply, and Apply is one undo
            step.
          </p>
        </header>

        {create && (view.name === "compose" || view.name === "working" || view.name === "failed") && (
          <p>The draft replaces the empty starter only after you review it.</p>
        )}

        {!create && (view.name === "compose" || view.name === "working" || view.name === "failed") && (
          <section aria-label="Selection">
            <strong>{selection ? `Selected lines ${selection.startLine}–${selection.endLine}` : "No selection"}</strong>
            <pre className="ai-selection-preview">
              {selection ? selectedText : "The whole diagram is sent and may be changed."}
            </pre>
          </section>
        )}

        {(view.name === "compose" || view.name === "failed") && (
          <>
            <label>
              {create ? "Description" : "Instruction"}
              <textarea
                value={instruction}
                rows={3}
                maxLength={6000}
                placeholder={
                  create
                    ? "For example: users sign in, then an admin approves"
                    : "For example: add a timeout path to this call"
                }
                onChange={(event) => setInstruction(event.target.value)}
              />
            </label>
            {create && <MaterialField value={material} onChange={setMaterial} />}
            {create && <ImageField draft={picture} />}
            {keyReady ? (
              <>
                <WhatWillBeSent request={request} model={settings.model} provider={settings.provider} />
                <p>
                  Model: {providerLabel}, {modelLabel}. Change it in Settings → AI assistant.
                </p>
                <details className="ai-copy-secondary">
                  <summary>Use your own assistant instead</summary>
                  <CopyPromptPanel
                    request={request}
                    reply={reply}
                    onReplyChange={setReply}
                    onCheck={checkReply}
                    canCheck={!readOnly}
                    create={Boolean(create)}
                    preparing={picture.busy}
                  />
                </details>
              </>
            ) : (
              <>
                <CopyPromptPanel
                  request={request}
                  reply={reply}
                  onReplyChange={setReply}
                  onCheck={checkReply}
                  canCheck={!readOnly}
                  create={Boolean(create)}
                  preparing={picture.busy}
                />
                <p>To send it straight from here instead, add your own API key in Settings → AI assistant.</p>
              </>
            )}
            {readOnly && <p role="alert">This document is read-only.</p>}
          </>
        )}

        {view.name === "failed" && (
          <div role="alert" className="ai-edit-failure">
            <p>{view.message}</p>
            {view.problems.length > 1 && (
              <ul>
                {view.problems.slice(0, 5).map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {working && (
          <p role="status" className="ai-edit-progress">
            {PHASE_TEXT[view.phase]}
            {view.phase === "drafting" && view.received > 0 ? ` ${view.received} characters received.` : ""}
          </p>
        )}

        {view.name === "questions" && (
          <section aria-label="Questions from the assistant">
            <p>The assistant needs more information before it changes anything.</p>
            {view.questions.map((question, index) => (
              <label key={question}>
                {question}
                <input
                  value={answers[index] ?? ""}
                  onChange={(event) =>
                    setAnswers(answers.map((value, at) => (at === index ? event.target.value : value)))
                  }
                />
              </label>
            ))}
          </section>
        )}

        {view.name === "confirm" && (
          <div role="alert" className="ai-edit-failure">
            <p>
              This proposal changes about {Math.round((view.outcome.rewrite?.share ?? 0) * 100)}% of the lines outside
              your selection ({view.outcome.rewrite?.changedLines} lines). Review it carefully before applying.
            </p>
          </div>
        )}

        {view.name === "review" && (
          <ProposalReview
            kind={kind}
            outcome={view.outcome}
            current={source}
            selection={selection}
            selectedGroups={selectedGroups}
            onSelectedGroupsChange={setSelectedGroups}
            applying={applying}
            applyError={applyError}
            readOnly={readOnly}
            confirmed={confirmed}
            onConfirmedChange={setConfirmed}
            onRenderFailed={(message) => setView({ name: "failed", message, problems: [] })}
            onInitialSelection={(initial) => setSelectedGroups(initial)}
            onApply={async (reviewed) => {
              setApplying(true);
              setApplyError("");
              try {
                const applied = await onApply(reviewed, source);
                if (applied) onClose();
                else
                  setApplyError(
                    "The change was not applied. The document or editing access changed; ask again to get a fresh proposal.",
                  );
              } catch {
                setApplyError("Could not apply the change. Your document was kept.");
              } finally {
                setApplying(false);
              }
            }}
          />
        )}

        {usage && view.name !== "working" && <p className="ai-edit-usage">{usageText(settings.model, usage)}</p>}

        <footer>
          {working && (
            <button type="button" onClick={() => abort.current?.abort()}>
              Cancel request
            </button>
          )}
          {view.name === "compose" && (
            <>
              <button type="button" onClick={onClose}>
                Close
              </button>
              {keyReady && (
                <button type="button" disabled={!canSend} onClick={() => void start(instruction)}>
                  Send
                </button>
              )}
            </>
          )}
          {view.name === "failed" && (
            <>
              <button type="button" onClick={onClose}>
                Close
              </button>
              <button type="button" onClick={() => setView({ name: "compose" })}>
                Edit instruction
              </button>
              {keyReady && via === "provider" && (
                <button type="button" disabled={!canSend} onClick={() => void start(instruction, view.problems)}>
                  Try again
                </button>
              )}
            </>
          )}
          {view.name === "questions" && (
            <>
              <button type="button" onClick={() => setView({ name: "compose" })}>
                Edit instruction
              </button>
              <button
                type="button"
                onClick={() => {
                  // With material or an image alone, keep saying what was asked for above the answers.
                  const asked = instruction.trim() || defaultInstructionFor(request);
                  const next = instructionWithAnswers(asked, view.questions, answers);
                  setInstruction(next);
                  if (via === "paste") setView({ name: "compose" });
                  else void start(next);
                }}
              >
                {via === "paste" ? "Update prompt" : "Send answers"}
              </button>
            </>
          )}
          {view.name === "confirm" && (
            <>
              <button type="button" onClick={() => setView({ name: "compose" })}>
                Discard proposal
              </button>
              <button type="button" onClick={() => setView({ name: "review", outcome: view.outcome })}>
                Review anyway
              </button>
            </>
          )}
          {view.name === "review" && (
            <>
              <button type="button" onClick={onClose}>
                Discard
              </button>
              <button type="button" onClick={() => setView({ name: "compose" })}>
                Edit instruction
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
