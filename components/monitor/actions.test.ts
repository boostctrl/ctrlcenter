import { describe, it, expect } from "vitest";
import { actionDone, actionFailure, actionUnsure } from "./actions";

// #869: a refused action read as a bare "HTTP 404".
describe("actionFailure", () => {
  it("says what didn't happen, and why in words", () => {
    expect(actionFailure("qBittorrent", "recheck Aftersun", "HTTP 404")).toBe("qBittorrent didn't recheck Aftersun: it's no longer there (404)");
    expect(actionFailure("qBittorrent", "recheck Aftersun", "HTTP 500")).toBe("qBittorrent didn't recheck Aftersun: it answered 500");
    expect(actionFailure("Seerr", "approve Dune", "Couldn't connect")).toBe("Seerr didn't approve Dune: it couldn't be reached");
    expect(actionFailure("Seerr", "approve Dune", "Timed out")).toBe("Seerr didn't approve Dune: it didn't answer in time");
    expect(actionFailure("Docker", "stop plex", "Network error")).toBe("Docker didn't stop plex: CtrlCenter couldn't be reached");
  });

  it("passes on a reason that's already words, and leaves out one that says nothing", () => {
    expect(actionFailure("Compose box", "stop plex", "No such container: it may have been removed")).toBe(
      "Compose box didn't stop plex: No such container: it may have been removed"
    );
    expect(actionFailure("Portainer", "restart plex", "Action failed")).toBe("Portainer didn't restart plex.");
    expect(actionFailure("Portainer", "restart plex", undefined)).toBe("Portainer didn't restart plex.");
  });
});

// It said it hadn't been done, when it had.
describe("actionUnsure", () => {
  it("says it may have been done, where no answer came in time", () => {
    expect(actionUnsure("Seerr", "approve Dune: Part Two in 4K")).toBe("Seerr didn't answer in time, but may have approved Dune: Part Two in 4K.");
    expect(actionUnsure("Docker", "stop plex")).toBe("Docker didn't answer in time, but may have stopped plex.");
    expect(actionUnsure("qBittorrent", "recheck Aftersun")).toBe("qBittorrent didn't answer in time, but may have begun to recheck Aftersun.");
  });
});

// #1138: once it had worked, only the status line under a name changed.
describe("actionDone", () => {
  it("says what was done, by the action's own words", () => {
    expect(actionDone("restart plex")).toBe("Restarted plex");
    expect(actionDone("stop start-page")).toBe("Stopped start-page");
    expect(actionDone("delete Aftersun and its files")).toBe("Deleted Aftersun and its files");
    expect(actionDone("recheck Aftersun")).toBe("Rechecking Aftersun");
  });
});
