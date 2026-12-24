import type { Page } from "@playwright/test";

type Row = {
  content: string;
  isComplete: boolean;
  isRemoved: boolean;
  day: string;
};

export type FakeBackend = {
  rows: Record<string, Row>;
  ordering: string[];
  calls: { command: string; args: Record<string, unknown> }[];
  /** Commands that currently reject, as the Rust side does on a DB error */
  failing: string[];
  /** While set, `get_todos` takes its snapshot but does not answer */
  holdLoads: boolean;
  /** While set, `add_todo` neither saves nor answers */
  holdAdds: boolean;
};

declare global {
  interface Window {
    backend: FakeBackend;
    __TAURI_INTERNALS__: {
      invoke: (
        command: string,
        args?: Record<string, unknown>
      ) => Promise<unknown>;
    };
  }
}

export type Seed = { id: string; content?: string; isComplete?: boolean };

/**
 * Stands in for src-tauri: the same commands, with the day taken from the
 * page's (fakeable) clock. The real rules are tested in src-tauri/src/sql.rs.
 */
export const installFakeBackend = (
  page: Page,
  seeds: Seed[],
  failing: string[] = []
) =>
  page.addInitScript(
    ({ seeds, failing }) => {
      const today = () => {
        const d = new Date();
        const pad = (n: number) => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      };

      const backend: FakeBackend = {
        rows: {},
        ordering: seeds.map(({ id }) => id),
        calls: [],
        failing,
        holdLoads: false,
        holdAdds: false,
      };
      for (const { id, content = id, isComplete = false } of seeds) {
        backend.rows[id] = {
          content,
          isComplete,
          isRemoved: false,
          day: today(),
        };
      }
      window.backend = backend;

      let day = today();
      const ensureDay = () => {
        if (day === today()) return;
        day = today();
        for (const [id, row] of Object.entries(backend.rows)) {
          if (row.isRemoved) delete backend.rows[id];
          else if (!row.isComplete) row.day = day;
        }
      };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const run = async (command: string, args: any) => {
        const { rows } = backend;
        switch (command) {
          case "get_todos": {
            ensureDay();
            const todos = Object.fromEntries(
              Object.entries(rows)
                .filter(
                  ([, row]) =>
                    !row.isRemoved && (row.day === today() || !row.isComplete)
                )
                .map(([id, { content, isComplete }]) => [
                  id,
                  { content, isComplete },
                ])
            );
            while (backend.holdLoads) {
              await new Promise((r) => setTimeout(r, 10));
            }
            return JSON.stringify(todos);
          }
          case "get_ordering":
            return JSON.stringify(backend.ordering);
          case "set_ordering":
            backend.ordering = JSON.parse(args.order);
            return true;
          case "add_todo":
            while (backend.holdAdds) {
              await new Promise((r) => setTimeout(r, 10));
            }
            ensureDay();
            rows[args.id] = {
              content: args.content,
              isComplete: false,
              isRemoved: false,
              day: today(),
            };
            return true;
          case "complete_todo":
          case "uncomplete_todo":
            rows[args.id].isComplete = command === "complete_todo";
            return true;
          case "remove_todo":
          case "unremove_todo":
            if (rows[args.id])
              rows[args.id].isRemoved = command === "remove_todo";
            return true;
          default:
            return 1; // plugin:event|listen and friends
        }
      };

      let callbackId = 0;
      Object.assign(window, {
        __TAURI_INTERNALS__: {
          metadata: {
            currentWindow: { label: "main" },
            currentWebview: { label: "main", windowLabel: "main" },
          },
          transformCallback: () => ++callbackId,
          unregisterCallback: () => {},
          invoke: (command: string, args: Record<string, unknown> = {}) => {
            backend.calls.push({ command, args });
            return backend.failing.includes(command)
              ? Promise.reject("the database said no")
              : run(command, args);
          },
        },
        __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
      });
    },
    { seeds, failing }
  );
