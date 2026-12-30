import type { BreakoutView, ParticipantView, PollView, SessionView } from "../contracts";
import { isPrivileged } from "../domain/session/meeting-session";
import { pollResults } from "../domain/session/polls";
import type { Participant } from "../domain/session/types";
import type { LiveSession } from "./ports";

function toParticipantView({ session }: LiveSession, p: Participant): ParticipantView {
  return {
    id: p.id,
    name: p.name,
    role: p.role,
    isOwner: p.isOwner,
    online: p.online,
    joinedAt: p.joinedAt ?? 0,
    mic: p.mic,
    cam: p.cam,
    avatar: p.avatar,
    photo: session.photoOf(p)?.id ?? null,
    videoBlocked: p.videoBlocked,
    canMultiPin: p.canMultiPin || isPrivileged(p),
    handRaisedAt: p.handRaisedAt,
    feedback: p.feedback,
    share: p.share,
    recording: p.recording,
    canRecord: p.canRecord,
    channel: session.interpretation.channelOf(p.id),
  };
}

/** Mesin perekam duduk di ruang utama sebagai peserta biasa yang tidak tercatat di rapat. */
export function createObserver(id: string): Participant {
  return {
    id,
    tabId: id,
    deviceId: id,
    name: "Perekam",
    role: "participant",
    isOwner: false,
    status: "joined",
    room: null,
    online: true,
    requestedAt: 0,
    joinedAt: 0,
    mic: false,
    cam: false,
    avatar: false,
    photo: null,
    micGranted: false,
    camGranted: false,
    videoBlocked: false,
    canMultiPin: false,
    handRaisedAt: null,
    feedback: null,
    share: null,
    recording: null,
    canRecord: false,
    hostKeyAttempts: 0,
  };
}

function breakoutView({ session }: LiveSession, viewer: Participant): BreakoutView {
  const { breakout } = session;
  // Yang masih di waiting room belum boleh tahu siapa saja yang ada di dalam.
  const inside = viewer.status === "joined";
  const active = inside && breakout.active;
  const privileged = inside && isPrivileged(viewer);
  const { status, options, rooms, assignments, endsAt, closesAt } = breakout;
  const find = (id: string | null | undefined) => rooms.find((room) => room.id === id) ?? null;
  const assigned = find(assignments.get(viewer.id));
  const choosing = active && options.allowChoose;
  return {
    status: privileged || active ? status : "none",
    options,
    rooms: privileged || choosing ? rooms : [],
    people:
      privileged || choosing
        ? session.joined().map((p) => ({
            id: p.id,
            name: p.name,
            isHost: p.role === "host",
            assignedTo: assignments.get(p.id) ?? null,
            room: p.room,
          }))
        : [],
    current: find(viewer.room),
    assigned: privileged || active ? assigned : null,
    prepared: privileged ? breakout.prepared.length : 0,
    endsAt,
    closesAt,
  };
}

function pollViews({ session }: LiveSession, viewer: Participant): PollView[] {
  const privileged = isPrivileged(viewer);
  return session.polls
    .all()
    .filter((poll) => privileged || poll.status === "open" || poll.resultsShared)
    .map((poll) => ({
      id: poll.id,
      title: poll.title,
      anonymous: poll.anonymous,
      quiz: poll.quiz,
      status: poll.status,
      // Kunci jawaban tidak boleh sampai ke browser peserta sebelum hasil dibagikan.
      questions:
        privileged || poll.resultsShared
          ? poll.questions
          : poll.questions.map((question) => ({ ...question, correct: [] })),
      answered: poll.responses.has(viewer.id),
      responses: poll.responses.size,
      results: privileged || poll.resultsShared ? pollResults(poll) : null,
      shared: poll.resultsShared,
    }));
}

/** Daftar peserta per ruangan, dibuat sekali per siaran karena sama untuk semua yang di dalamnya. */
export function participantsByRoom(live: LiveSession): Map<string | null, ParticipantView[]> {
  const rooms = new Map<string | null, ParticipantView[]>();
  for (const p of live.session.joined()) {
    const list = rooms.get(p.room) ?? [];
    list.push(toParticipantView(live, p));
    rooms.set(p.room, list);
  }
  return rooms;
}

export function sessionView(
  live: LiveSession,
  viewer: Participant,
  participants: ParticipantView[],
  now: number,
): SessionView {
  const { session, meeting } = live;
  const inside = viewer.status === "joined";
  const privileged = inside && isPrivileged(viewer);
  const permissions = session.mediaPermissions(viewer);
  const options = meeting.props.options;
  const roomShare = inside ? session.roomShareFor(viewer) : undefined;
  const { recording, stream } = session.broadcast;
  const captured = inside && (viewer.room === null || privileged);
  return {
    code: session.code,
    topic: meeting.props.topic,
    selfId: viewer.id,
    status: viewer.status,
    serverNow: now,
    liveSince: session.liveSince,
    endsAt: live.endsAt,
    settings: session.settings,
    participants: inside ? participants : [],
    hostName: inside ? (session.host()?.name ?? null) : null,
    waiting: privileged ? session.waiting().map((p) => ({ id: p.id, name: p.name, photo: session.photoOf(p)?.id ?? null })) : [],
    spotlight: inside
      ? session.spotlight.filter((id) => participants.some((p) => p.id === id))
      : [],
    breakout: breakoutView(live, viewer),
    roomShare: roomShare ? toParticipantView(live, roomShare) : null,
    polls: inside ? pollViews(live, viewer) : [],
    interpretation: {
      active: inside && session.interpretation.active,
      languages: inside ? session.interpretation.languages() : [],
      interpreters: privileged ? session.interpretation.interpreters : [],
      mine:
        session.interpretation.interpreters.find((i) => i.participantId === viewer.id)?.languages ??
        null,
    },
    e2ee: options.e2ee,
    cloud: session.canBroadcast,
    recording: captured ? recording : null,
    stream: captured ? stream : null,
    can: {
      unmute: permissions.mic,
      startVideo: permissions.cam,
      record: inside && session.mayRecord(viewer),
    },
    entry: {
      muted: session.settings.muteOnEntry && !viewer.isOwner,
      videoOff: viewer.isOwner ? !options.hostVideo : !options.participantVideo,
    },
    passcode: inside && !live.observers.has(viewer.id) ? meeting.props.passcode : "",
    hostKey: viewer.isOwner && inside ? meeting.props.hostKey : null,
  };
}
