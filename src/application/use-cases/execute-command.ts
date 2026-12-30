import type { SessionCommand } from "../../contracts";
import type { MeetingSession } from "../../domain/session/meeting-session";
import type { ChatFile } from "../../domain/session/types";
import { DomainError } from "../../domain/shared/domain-error";
import type { Clock, FileStorage, IdGenerator, ReportRepository } from "../ports";
import type { Broadcasts } from "../broadcasts";
import type { SessionRunner } from "../session-runner";

/** Menerjemahkan perintah dari peserta menjadi tindakan pada rapat. */
export class ExecuteCommandUseCase {
  constructor(
    private readonly runner: SessionRunner,
    private readonly broadcasts: Broadcasts,
    private readonly files: FileStorage,
    private readonly reports: ReportRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async execute(code: string, actorId: string, command: SessionCommand): Promise<void> {
    const now = this.clock.now();

    if (command.name === "chat_send") {
      const file = command.fileId ? await this.requireFile(command.fileId) : null;
      return this.runner.run(code, (session) =>
        session.sendChat(actorId, { ...command, id: this.ids.uuid(), file }, now),
      );
    }
    if (command.name === "report") {
      const names = await this.runner.run(code, (session) => ({
        reporterName: session.require(actorId).name,
        reportedName: command.participantId ? session.require(command.participantId).name : null,
      }));
      const { reason, detail } = command;
      return this.reports.add({ meetingCode: code, ...names, reason, detail, at: now });
    }
    if (command.name === "cloud_record") return this.broadcasts.record(code, actorId, command.action);
    if (command.name === "stream_start") return this.broadcasts.startStream(code, actorId, command);
    if (command.name === "stream_stop") return this.broadcasts.stopStream(code, actorId);
    if (command.name === "media_ready") this.runner.reapplyPermissions(code, actorId);

    return this.runner.run(code, (session) => this.apply(session, actorId, command, now));
  }

  private async requireFile(id: string): Promise<ChatFile> {
    const file = await this.files.describe(id);
    if (!file) throw new DomainError("not_found", "File tidak ditemukan.");
    return file;
  }

  private apply(
    session: MeetingSession,
    actor: string,
    command: Exclude<
      SessionCommand,
      { name: "chat_send" | "report" | "cloud_record" | "stream_start" | "stream_stop" }
    >,
    now: number,
  ): void {
    switch (command.name) {
      case "media_ready":
        return;
      case "report_media":
        return session.reportMedia(actor, command.mic, command.cam, command.avatar);
      case "set_photo":
        return session.setPhoto(actor, command.jpeg ? { id: this.ids.uuid(), jpeg: command.jpeg } : null);
      case "leave":
        return session.leave(actor, now, command.newHostId);
      case "end":
        return session.end(actor, now);

      case "admit":
        return session.admit(actor, command.ids, now);
      case "send_to_waiting":
        return session.sendToWaitingRoom(actor, command.participantId, now);
      case "message_waiting":
        return session.messageWaitingRoom(actor, command.text);
      case "remove":
        return session.remove(actor, command.participantId, now);

      case "mute":
        return session.mute(actor, command.participantId);
      case "mute_all":
        return session.muteAll(actor, command.allowUnmute);
      case "ask_unmute":
        return session.askUnmute(actor, command.participantId);
      case "ask_unmute_all":
        return session.askUnmute(actor, "all");
      case "stop_video":
        return session.stopVideo(actor, command.participantId);
      case "ask_start_video":
        return session.askStartVideo(actor, command.participantId);

      case "make_host":
        return session.makeHost(actor, command.participantId);
      case "set_cohost":
        return session.setCohost(actor, command.participantId, command.cohost);
      case "reclaim_host":
        return session.reclaimHost(actor);
      case "claim_host":
        return session.claimHost(actor, command.hostKey, now);
      case "allow_multi_pin":
        return session.setMultiPin(actor, command.participantId, command.allowed);
      case "rename":
        return session.rename(actor, command.participantId, command.newName);

      case "update_settings":
        return session.updateSettings(actor, command.changes);
      case "suspend_activities":
        return session.suspendActivities(actor);
      case "spotlight":
        return session.setSpotlight(actor, command.participantId, command.mode);

      case "share_start":
        return session.startShare(actor, command.kind, now, command.toRooms);
      case "share_stop":
        return session.stopShare(actor, command.participantId ?? actor);
      case "share_update":
        return session.updateShare(actor, command);
      case "annotate":
        return session.annotate(actor, command.sharerId, command.shape);
      case "annotate_clear":
        return session.clearAnnotations(actor, command.sharerId, command.scope);

      case "breakout_create":
        return session.createBreakout(actor, command.count, command.mode, this.ids.random);
      case "breakout_options":
        return session.updateBreakoutOptions(actor, command.changes);
      case "breakout_room":
        return session.editBreakoutRoom(actor, command.edit);
      case "breakout_assign":
        return session.assignBreakout(actor, command.participantId, command.roomId);
      case "breakout_open":
        return session.openBreakout(actor, now);
      case "breakout_close":
        return session.closeBreakout(actor, now);
      case "breakout_join":
        return session.joinBreakout(actor, command.roomId);
      case "breakout_return":
        return session.returnToMain(actor);
      case "breakout_broadcast":
        return session.broadcastToBreakout(actor, command.text);
      case "breakout_help":
        return session.askBreakoutHelp(actor);

      case "poll_save":
        return session.savePoll(actor, command.poll);
      case "poll_manage":
        return session.managePoll(actor, command.pollId, command.action);
      case "poll_submit":
        return session.submitPoll(actor, command.pollId, command.answers);

      case "interpretation_set":
        return session.setInterpretation(actor, command.active, command.interpreters);
      case "interpretation_channel":
        return session.switchInterpretationChannel(actor, command.language);

      case "record_state":
        return session.setRecording(actor, command.state);
      case "record_request":
        return session.requestRecording(actor);
      case "record_allow":
        return session.allowRecording(actor, command.participantId, command.allowed);
      case "caption": {
        const { id, text, language, final } = command;
        return session.caption(actor, { id, text, language, final });
      }

      case "chat_edit":
        return session.editChat(actor, command.messageId, command.text, now);
      case "chat_delete":
        return session.deleteChat(actor, command.messageId);
      case "chat_react":
        return session.reactToChat(actor, command.messageId, command.emoji);

      case "react":
        return session.react(actor, command.emoji);
      case "raise_hand":
        return session.raiseHand(actor, command.raised, now);
      case "lower_hand":
        return session.lowerHand(actor, command.participantId);
      case "lower_all_hands":
        return session.lowerHand(actor, "all");
      case "feedback":
        return session.setFeedback(actor, command.value);
    }
  }
}
