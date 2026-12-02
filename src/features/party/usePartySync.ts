import { useEffect, useRef } from "react";
import { correction, expectedPositionMs } from "./protocol";
import { canControl, partyClockNow, publishPlayback, setPresence, useParty } from "./party";

/**
 * Keeps a <video> in step with the party: applies remote play/pause/seek,
 * corrects drift by seeking or gently nudging the playback rate, and reports
 * this member's buffering state. Local user actions go through `act`.
 */
export function usePartySync(video: HTMLVideoElement | null, mediaKey: string, ready: boolean) {
  const party = useParty((s) => s.party);
  const active = Boolean(party && party.mediaKey === mediaKey);
  const nudging = useRef(false);

  useEffect(() => {
    if (!active || !video || !ready) return;
    const tick = () => {
      const { playback } = useParty.getState();
      if (!playback || (playback.media_key && playback.media_key !== mediaKey)) return;
      const durationMs = Number.isFinite(video.duration) ? video.duration * 1000 : 0;
      const expected = expectedPositionMs(playback, partyClockNow(), durationMs);
      if (playback.paused && !video.paused) video.pause();
      if (!playback.paused && video.paused && !video.ended) void video.play().catch(() => {});
      const fix = correction(video.currentTime * 1000, expected, playback, nudging.current);
      if (fix.type === "seek") {
        nudging.current = false;
        video.playbackRate = playback.rate;
        video.currentTime = fix.positionMs / 1000;
      } else if (fix.type === "nudge") {
        nudging.current = true;
        video.playbackRate = fix.rate;
      } else if (nudging.current || Math.abs(video.playbackRate - playback.rate) > 0.001) {
        nudging.current = false;
        video.playbackRate = playback.rate;
      }
    };
    tick();
    const interval = setInterval(tick, 1000);
    const unsubscribe = useParty.subscribe((s, prev) => {
      if (s.playback !== prev.playback) tick();
    });
    return () => {
      clearInterval(interval);
      unsubscribe();
    };
  }, [active, video, ready, mediaKey]);

  useEffect(() => {
    if (!active || !video) return;
    setPresence("loading", mediaKey);
    const buffering = () => setPresence("buffering", mediaKey);
    const readyNow = () => setPresence("ready", mediaKey);
    video.addEventListener("waiting", buffering);
    video.addEventListener("playing", readyNow);
    video.addEventListener("canplay", readyNow);
    return () => {
      video.removeEventListener("waiting", buffering);
      video.removeEventListener("playing", readyNow);
      video.removeEventListener("canplay", readyNow);
      setPresence("browsing", null);
    };
  }, [active, video, mediaKey]);

  return {
    active,
    canControl: !active || canControl(party),
    /** Call after a user play/pause/seek/speed change; returns false if the host has locked controls. */
    act(paused: boolean, positionMs: number, rate: number) {
      if (!active) return true;
      return publishPlayback(paused, positionMs, rate);
    }
  };
}
