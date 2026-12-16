import * as Modal from "@radix-ui/react-dialog";
import { useRef, useState } from "react";
import { t } from "./model";

type Request = {
  requestId?: string;
  title: string;
  accept: string;
  detail?: string;
  initial?: string;
  validate?: (s: string) => boolean;
  danger?: boolean;
};
let requestId: string | undefined;
export function cancelQuestion(id: string) {
  if (requestId === id) answer(null);
}
let show: (request: Request | null) => void;
let finish: ((s: string | null) => void) | undefined;
export const asking = () => !!finish;
export function ask(request: Request) {
  if (finish) return Promise.resolve(null);
  return new Promise<string | null>((resolve) => {
    requestId = request.requestId;
    finish = resolve;
    show(request);
  });
}
function answer(value: string | null) {
  const resolve = finish;
  requestId = undefined;
  finish = undefined;
  show(null);
  resolve?.(value);
}
export function Ask() {
  const [request, set] = useState<Request | null>(null);
  show = set;
  const last = useRef(request);
  if (request) last.current = request;
  const item = last.current;
  return (
    <Modal.Root
      open={!!request}
      onOpenChange={(open) => {
        if (!open) answer(null);
      }}
    >
      {item && (
        <Modal.Portal>
          <Modal.Overlay className="shade ask-shade" />
          <Modal.Content
            className={item.requestId ? "modal ask mcp-preview" : "modal ask"}
            aria-describedby={item.detail ? "question-detail" : undefined}
            onOpenAutoFocus={(e) => {
              const field =
                document.querySelector<HTMLInputElement>(".ask input");
              if (field) {
                e.preventDefault();
                field.select();
              }
            }}
          >
            <Modal.Title>{item.title}</Modal.Title>
            {item.detail && (
              <Modal.Description id="question-detail">
                {item.detail}
              </Modal.Description>
            )}
            <Question {...item} />
          </Modal.Content>
        </Modal.Portal>
      )}
    </Modal.Root>
  );
}
function Question({ title, initial, accept, validate, danger }: Request) {
  const [value, set] = useState(initial ?? "");
  const valid = !validate || validate(value.trim());
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) answer(value.trim());
      }}
    >
      {initial !== undefined && (
        <input
          aria-label={title}
          value={value}
          onChange={(e) => set(e.target.value)}
          aria-invalid={!valid}
        />
      )}
      <div className="line">
        <button type="button" onClick={() => answer(null)}>
          {t("Отмена", "Cancel")}
        </button>
        <button
          type="submit"
          disabled={!valid}
          className={danger ? "danger" : "primary"}
        >
          {accept}
        </button>
      </div>
    </form>
  );
}
