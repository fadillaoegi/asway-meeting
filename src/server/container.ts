import type { ParticipantChannel } from "../application/ports";
import { Broadcasts } from "../application/broadcasts";
import { SessionRunner } from "../application/session-runner";
import { AttendanceUseCase } from "../application/use-cases/attendance";
import { BackgroundsUseCase } from "../application/use-cases/backgrounds";
import { ExecuteCommandUseCase } from "../application/use-cases/execute-command";
import { FilesUseCase } from "../application/use-cases/files";
import { MeetingsUseCase } from "../application/use-cases/meetings";
import { RecordingsUseCase } from "../application/use-cases/recordings";
import {
  DiskFileStorage,
  JsonMaterialsRepository,
  JsonMeetingReportRepository,
  JsonMeetingRepository,
  JsonReportRepository,
} from "../infrastructure/file-repositories";
import { DiskBackgrounds, JsonBackgroundRepository } from "../infrastructure/background-storage";
import { GoogleDrive } from "../infrastructure/google-drive";
import { InMemorySessionStore } from "../infrastructure/in-memory-session-store";
import { LiveKitEgressExporter } from "../infrastructure/livekit-egress-exporter";
import { LiveKitMediaGateway } from "../infrastructure/livekit-media-gateway";
import { DiskRecordingFiles, JsonRecordingRepository } from "../infrastructure/recording-storage";
import {
  consoleLogger,
  systemClock,
  systemIds,
  systemScheduler,
} from "../infrastructure/system";
import type { Config } from "./config";

/** Satu-satunya tempat implementasi konkret dirangkai. */
export function createContainer(config: Config, channel: ParticipantChannel) {
  const sessions = new InMemorySessionStore();
  const meetings = new JsonMeetingRepository(config.dataDirectory);
  const files = new DiskFileStorage(config.dataDirectory);
  const reports = new JsonReportRepository(config.dataDirectory);
  const meetingReports = new JsonMeetingReportRepository(config.dataDirectory);
  const materials = new JsonMaterialsRepository(config.dataDirectory);
  const media = new LiveKitMediaGateway(config.livekit);
  const runner = new SessionRunner(
    sessions,
    media,
    channel,
    meetingReports,
    materials,
    systemScheduler,
    systemIds,
    systemClock,
    consoleLogger,
  );
  const recordings = new JsonRecordingRepository(config.dataDirectory);
  const recordingLibrary = new RecordingsUseCase(
    meetings,
    recordings,
    new DiskRecordingFiles(config.dataDirectory),
    systemIds,
  );
  const broadcasts = new Broadcasts(
    config.egress && new LiveKitEgressExporter(config.livekit, config.egress),
    sessions,
    recordings,
    runner,
    channel,
    systemIds,
    systemClock,
    systemScheduler,
    consoleLogger,
  );

  return {
    meetings: new MeetingsUseCase(
      meetings,
      sessions,
      meetingReports,
      materials,
      recordingLibrary,
      systemIds,
      systemClock,
    ),
    recordings: recordingLibrary,
    broadcasts,
    files: new FilesUseCase(files, sessions),
    backgrounds: new BackgroundsUseCase(
      new JsonBackgroundRepository(config.dataDirectory),
      new DiskBackgrounds(config.dataDirectory),
      config.googleDrive && new GoogleDrive(config.googleDrive),
      systemIds,
      systemClock,
      systemScheduler,
      consoleLogger,
    ),
    attendance: new AttendanceUseCase(
      meetings,
      sessions,
      materials,
      runner,
      systemIds,
      systemClock,
      systemScheduler,
      config.limits,
      config.egress !== null,
    ),
    commands: new ExecuteCommandUseCase(runner, broadcasts, files, reports, systemIds, systemClock),
  };
}

export type Container = ReturnType<typeof createContainer>;

// server.ts dan route handler Next berada di bundle berbeda dalam satu proses yang sama,
// jadi keduanya bertemu lewat globalThis.
const holder = globalThis as typeof globalThis & { __aswayContainer?: Container };

export function registerContainer(container: Container) {
  holder.__aswayContainer = container;
}

export function registeredContainer(): Container | undefined {
  return holder.__aswayContainer;
}
