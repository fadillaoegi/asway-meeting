"use client";

import { Download, FileText, MoreHorizontal, Paperclip, Reply, SendHorizontal, Smile, X } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { ChatMessage, ChatPolicy } from "@/contracts";
import { downloadText, formatSize, formatTime } from "@/client/format";
import { meetingsApi } from "@/client/gateways/meetings-api";
import { msg, t, translate } from "@/client/i18n";
import { cx, MenuDivider, MenuItem, MenuLabel, Popover } from "@/client/ui";
import { useController, useMe, useMeeting, useView } from "./context";
import { errorText } from "./controller";
import { EmojiGrid } from "./emoji";

const POLICIES: { value: ChatPolicy; label: string }[] = [
  { value: "none", label: msg("Tidak ada") },
  { value: "hosts", label: msg("Hanya host dan co-host") },
  { value: "everyone", label: msg("Semua orang") },
  { value: "direct", label: msg("Semua orang, termasuk chat langsung") },
];

const ICON = "rounded-lg p-1.5 text-fog hover:bg-white/10 hover:text-white [&_svg]:size-4";

function recipientLabel(message: ChatMessage, selfId: string): string {
  if (message.to.kind === "everyone") return t("semua orang");
  if (message.to.kind === "hosts") return t("host dan co-host");
  return message.to.id === selfId ? t("Anda||objek") : message.to.name;
}

export function ChatPanel() {
  const controller = useController();
  const me = useMe();
  const view = useView();
  const chat = useMeeting((s) => s.chat);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [chat.length]);

  function save() {
    const lines = chat
      .filter((m) => !m.deleted)
      .map(
        (m) =>
          t("{time} Dari {from} ke {to}: {text}", {
            time: formatTime(m.sentAt),
            from: m.fromName,
            to: recipientLabel(m, me.id),
            text: m.text + (m.file ? ` [${m.file.name}]` : ""),
          }),
      );
    downloadText(`chat-${view.code}.txt`, "text/plain", lines.join("\n"));
  }

  return (
    <section aria-label="Chat" className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-12 shrink-0 items-center justify-between pr-2 pl-4">
        <h2 className="font-medium">Chat</h2>
        <span className="flex">
          <Popover
            align="end"
            trigger={(props) => (
              <button type="button" {...props} aria-label={t("Opsi chat")} className={ICON}>
                <MoreHorizontal />
              </button>
            )}
          >
            {(close) => (
              <>
                <MenuItem disabled={chat.length === 0} onClick={() => (close(), save())}>
                  <Download className="size-4" /> {t("Simpan chat")}
                </MenuItem>
                {me.isPrivileged && (
                  <>
                    <MenuDivider />
                    <MenuLabel>{t("Peserta boleh mengirim chat ke")}</MenuLabel>
                    {POLICIES.map(({ value, label }) => (
                      <MenuItem
                        key={value}
                        checked={view.settings.chat === value}
                        onClick={() => {
                          close();
                          void controller.send({ name: "update_settings", changes: { chat: value } });
                        }}
                      >
                        {translate(label)}
                      </MenuItem>
                    ))}
                  </>
                )}
              </>
            )}
          </Popover>
          <button type="button" aria-label={t("Tutup chat")} className={ICON} onClick={controller.toggleChat}>
            <X />
          </button>
        </span>
      </header>

      <div ref={list} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-2" aria-live="polite">
        {chat.length === 0 && (
          <p className="pt-8 text-center text-sm text-fog">
            {t("Belum ada pesan. Pesan sebelum Anda masuk tidak ditampilkan.")}
          </p>
        )}
        {chat.map((message) => (
          <Message
            key={message.id}
            message={message}
            onReply={() => (setEditing(null), setReplyTo(message))}
            onEdit={() => (setReplyTo(null), setEditing(message))}
          />
        ))}
      </div>

      <Composer
        key={editing?.id ?? "new"}
        editing={editing}
        replyTo={replyTo}
        onDone={() => {
          setReplyTo(null);
          setEditing(null);
        }}
      />
    </section>
  );
}

function Message({ message, onReply, onEdit }: { message: ChatMessage; onReply(): void; onEdit(): void }) {
  const controller = useController();
  const me = useMe();
  const mine = message.fromId === me.id;
  const direct = message.to.kind === "direct";
  const canDelete = mine || (me.isPrivileged && message.to.kind === "everyone");
  const react = (emoji: string) =>
    void controller.send({ name: "chat_react", messageId: message.id, emoji });

  return (
    <article data-testid="chat-message" className="group relative text-sm">
      <p className="mb-1 text-xs text-fog">
        <span className="font-medium text-white">{mine ? t("Anda") : message.fromName}</span>{" "}
        {t("ke {name}", { name: recipientLabel(message, me.id) })} {direct && <span className="text-[#ff9a9d]">{t("(pesan langsung)")}</span>}
        <time className="ml-2">{formatTime(message.sentAt)}</time>
      </p>
      {message.deleted ? (
        <p className="text-fog italic">{t("Pesan dihapus")}</p>
      ) : (
        <div className="w-fit max-w-full rounded-lg bg-tile px-3 py-2">
          {message.replyTo && (
            <p className="mb-1.5 rounded bg-white/5 px-2 py-1 text-xs text-fog">
              <span className="block font-medium">{message.replyTo.fromName}</span>
              <span className="line-clamp-2">{message.replyTo.text || t("Lampiran")}</span>
            </p>
          )}
          {message.text && (
            <p className="break-words whitespace-pre-wrap">
              <Linkified text={message.text} />
              {message.editedAt && <span className="ml-1 text-xs text-fog">{t("(diubah)")}</span>}
            </p>
          )}
          {message.file && (
            <a
              href={`/api/files/${message.file.id}`}
              download={message.file.name}
              className="mt-1 flex items-center gap-2 rounded-lg bg-white/5 p-2 hover:bg-white/10"
            >
              <FileText className="size-5 shrink-0" />
              <span className="min-w-0">
                <span className="block truncate">{message.file.name}</span>
                <span className="text-xs text-fog">{formatSize(message.file.size)}</span>
              </span>
            </a>
          )}
        </div>
      )}
      <div className="mt-1 flex flex-wrap gap-1">
        {Object.entries(message.reactions).map(([emoji, ids]) => (
          <button
            key={emoji}
            type="button"
            aria-pressed={ids.includes(me.id)}
            onClick={() => react(emoji)}
            className={cx("rounded-full border px-2 text-xs", ids.includes(me.id) ? "border-brand bg-brand/30" : "border-edge")}
          >
            {emoji} {ids.length}
          </button>
        ))}
      </div>
      {!message.deleted && (
        <div className="absolute -top-1 right-0 flex rounded-lg bg-raised opacity-0 shadow group-hover:opacity-100 focus-within:opacity-100 has-[[aria-expanded=true]]:opacity-100">
          <Popover
            align="end"
            trigger={(props) => (
              <button type="button" {...props} aria-label={t("Beri reaksi")} className={ICON}>
                <Smile />
              </button>
            )}
          >
            {(close) => <EmojiGrid onPick={(emoji) => (close(), react(emoji))} />}
          </Popover>
          <button type="button" aria-label={t("Balas")} className={ICON} onClick={onReply}>
            <Reply />
          </button>
          {(mine || canDelete) && (
            <Popover
              align="end"
              trigger={(props) => (
                <button type="button" {...props} aria-label={t("Opsi pesan")} className={ICON}>
                  <MoreHorizontal />
                </button>
              )}
            >
              {(close) => (
                <>
                  {mine && message.text && <MenuItem onClick={() => (close(), onEdit())}>{t("Ubah")}</MenuItem>}
                  {canDelete && (
                    <MenuItem
                      danger
                      onClick={() => {
                        close();
                        void controller.send({ name: "chat_delete", messageId: message.id });
                      }}
                    >
                      {t("Hapus")}
                    </MenuItem>
                  )}
                </>
              )}
            </Popover>
          )}
        </div>
      )}
    </article>
  );
}

function Linkified({ text }: { text: string }) {
  return text.split(/(https?:\/\/[^\s<>"]+)/g).map((part, index) =>
    index % 2 === 1 ? (
      <a key={index} href={part} target="_blank" rel="noopener noreferrer" className="text-[#7fd6c8] underline">
        {part}
      </a>
    ) : (
      part
    ),
  );
}

function Composer({
  editing,
  replyTo,
  onDone,
}: {
  editing: ChatMessage | null;
  replyTo: ChatMessage | null;
  onDone(): void;
}) {
  const controller = useController();
  const me = useMe();
  const { participants, settings, code } = useView();
  const chosen = useMeeting((s) => s.chatTo);
  const [text, setText] = useState(editing?.text ?? "");
  const [uploading, setUploading] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);

  const policy = me.isPrivileged ? "direct" : settings.chat;
  const people = participants.filter(
    (p) => p.id !== me.id && (policy === "direct" || p.role !== "participant"),
  );
  const options = [
    ...(policy === "everyone" || policy === "direct" ? [{ value: "everyone", label: t("Semua orang") }] : []),
    { value: "hosts", label: t("Host dan co-host") },
    ...people.map((p) => ({ value: p.id, label: p.name })),
  ];
  // Penerima yang dipilih bisa sudah keluar, atau tidak lagi diizinkan host.
  const to = options.some((o) => o.value === chosen) ? chosen : options[0].value;

  useEffect(() => {
    if (editing || replyTo) input.current?.focus();
  }, [editing, replyTo]);

  if (policy === "none") {
    return <p className="border-t border-edge p-4 text-center text-sm text-fog">{t("Host menonaktifkan chat.")}</p>;
  }

  async function submit(fileId?: string) {
    if (!text.trim() && !fileId) return;
    const ok = await controller.send(
      editing
        ? { name: "chat_edit", messageId: editing.id, text }
        : {
            name: "chat_send",
            to: to === "everyone" || to === "hosts" ? to : { participantId: to },
            text,
            fileId,
            replyToId: replyTo?.id,
          },
    );
    if (!ok) return;
    setText("");
    onDone();
  }

  async function attach(file: File) {
    setUploading(true);
    try {
      await submit((await meetingsApi.upload(code, file)).id);
    } catch (e) {
      controller.toast(errorText(e), "error");
    } finally {
      setUploading(false);
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
    if (event.key === "Escape") onDone();
  }

  return (
    <div className="shrink-0 border-t border-edge p-3">
      {(editing || replyTo) && (
        <p className="mb-2 flex items-center justify-between rounded-lg bg-tile px-3 py-1.5 text-xs text-fog">
          {editing ? t("Mengubah pesan") : t("Membalas {name}", { name: replyTo!.fromName })}
          <button type="button" aria-label={t("Batal")} onClick={onDone}>
            <X className="size-3.5" />
          </button>
        </p>
      )}
      {!editing && (
        <label className="mb-2 flex items-center gap-2 text-xs text-fog">
          {t("Ke")}
          <select
            aria-label={t("Penerima chat")}
            value={to}
            onChange={(e) => controller.store.setState({ chatTo: e.target.value })}
            className="min-w-0 flex-1 rounded-md border border-edge bg-tile px-2 py-1 text-white"
          >
            {options.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="rounded-lg border border-edge bg-tile focus-within:border-fog">
        <textarea
          ref={input}
          aria-label={t("Tulis pesan")}
          rows={2}
          maxLength={4000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={uploading ? t("Mengunggah file…") : t("Tulis pesan…")}
          className="block w-full resize-none bg-transparent px-3 pt-2 text-sm outline-none placeholder:text-fog"
        />
        <div className="flex items-center gap-0.5 p-1">
          <label className={cx(ICON, "cursor-pointer")} title={t("Kirim file")}>
            <Paperclip />
            <span className="sr-only">{t("Kirim file")}</span>
            <input
              type="file"
              className="sr-only"
              disabled={uploading || editing !== null}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void attach(file);
              }}
            />
          </label>
          <Popover
            trigger={(props) => (
              <button type="button" {...props} aria-label={t("Sisipkan emoji")} className={ICON}>
                <Smile />
              </button>
            )}
          >
            {() => <EmojiGrid onPick={(emoji) => setText((value) => value + emoji)} />}
          </Popover>
          <button
            type="button"
            aria-label={t("Kirim")}
            disabled={!text.trim()}
            onClick={() => void submit()}
            className="ml-auto rounded-lg bg-brand p-1.5 disabled:opacity-40"
          >
            <SendHorizontal className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
