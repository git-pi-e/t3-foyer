import { useState } from "react";

import { useConfig } from "../../core/config";
import { useAskVault, useWorkspace } from "../../core/data";
import { joinPath } from "../../core/format";
import { writableFolder } from "../../core/model";
import { openSettings } from "../../core/ui-state";
import { useLocalEnvironment, useWriteFile } from "../../host/files";
import { useNavigation } from "../../host/navigation";
import { Button, Icon, Popover, toast } from "../../ui/kit";

function Ask({ close }: { readonly close: () => void }) {
  const ask = useAskVault();
  const [question, setQuestion] = useState("");
  return (
    <form
      className="fy-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (question.trim() === "") return;
        close();
        void ask(question.trim());
      }}
    >
      <label htmlFor="fy-ask">Ask your notes</label>
      <textarea
        id="fy-ask"
        autoFocus
        rows={3}
        value={question}
        placeholder="What did I decide about pricing?"
        onChange={(event) => setQuestion(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }}
      />
      <Button type="submit" look="solid" disabled={question.trim() === ""}>
        Open as a new thread
      </Button>
    </form>
  );
}

const twoDigits = (value: number) => String(value).padStart(2, "0");

/** A sortable file name in local time, such as `2026-12-24-1530-05.md`. */
export function noteName(at: Date): string {
  const day = [at.getFullYear(), twoDigits(at.getMonth() + 1), twoDigits(at.getDate())].join("-");
  return `${day}-${twoDigits(at.getHours())}${twoDigits(at.getMinutes())}-${twoDigits(at.getSeconds())}.md`;
}

function Capture({ close }: { readonly close: () => void }) {
  const { vault } = useConfig();
  const local = useLocalEnvironment();
  const write = useWriteFile();
  const navigation = useNavigation();
  const { projects } = useWorkspace();
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const folder = writableFolder(projects, local, vault.path);
  if (vault.path !== "" && folder === null) {
    return (
      <div className="fy-form">
        <p>T3 Code only saves files inside its projects. Add {vault.path} as a project to save notes there.</p>
        <Button
          look="solid"
          onClick={() => {
            close();
            navigation.addProject();
          }}
        >
          Add a project
        </Button>
      </div>
    );
  }
  if (folder === null || local === null) {
    return (
      <div className="fy-form">
        <p>Choose your notes folder first. New notes are saved there as Markdown files.</p>
        <Button
          look="solid"
          onClick={() => {
            close();
            openSettings("vault");
          }}
        >
          Choose a folder
        </Button>
      </div>
    );
  }
  const save = async () => {
    setSaving(true);
    const path = joinPath("", folder.inside, vault.inboxFolder, noteName(new Date())).replace(/^\//, "");
    const saved = await write(local, folder.root, path, `${note.trim()}\n`);
    setSaving(false);
    // A failed save keeps the panel open, so the text is not lost.
    toast(saved ? `Saved to ${path}` : `Could not save to ${joinPath(folder.root, path)}`);
    if (saved) close();
  };
  return (
    <form
      className="fy-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <label htmlFor="fy-note">New note</label>
      <textarea
        id="fy-note"
        autoFocus
        rows={4}
        value={note}
        placeholder="Capture a thought."
        onChange={(event) => setNote(event.currentTarget.value)}
      />
      <Button type="submit" look="solid" disabled={saving || note.trim() === ""}>
        {saving ? "Saving" : `Save to ${vault.inboxFolder || "your notes"}`}
      </Button>
    </form>
  );
}

export function AskBar() {
  return (
    <span className="fy-pill fy-ask">
      <Popover
        align="start"
        trigger={(button) => (
          <button type="button" {...button}>
            Ask my brain
          </button>
        )}
      >
        {(close) => <Ask close={close} />}
      </Popover>
      <Popover
        align="start"
        trigger={(button) => (
          <button type="button" aria-label="New note" title="New note" {...button}>
            <Icon name="plus" size={16} />
          </button>
        )}
      >
        {(close) => <Capture close={close} />}
      </Popover>
    </span>
  );
}
