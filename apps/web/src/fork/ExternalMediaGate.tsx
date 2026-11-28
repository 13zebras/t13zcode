import { useGT } from "gt-react";
import { AudioLinesIcon, FilmIcon, ImageIcon } from "lucide-react";
import {
  createContext,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";

import { Button } from "../components/ui/button";
import { updateClientSettings, useClientSettings } from "../hooks/useSettings";
import { cn } from "../lib/utils";
import { externalMediaHost } from "./externalMedia";

/** True below a gate the user opened, so the media renders as upstream renders it. */
export const ExternalMediaAllowedContext = createContext(false);

const KIND_ICONS = { image: ImageIcon, video: FilmIcon, audio: AudioLinesIcon };

/**
 * Holds back remote media until the user asks for it, so rendering a reply contacts no other host.
 * The standalone placeholder has the frame a loading image shows, so loading moves nothing more
 * than a late image would.
 */
export function ExternalMediaGate(props: {
  readonly uri: string;
  readonly kind: "image" | "video" | "audio";
  readonly alt: string;
  readonly copyMarkdown: string | undefined;
  readonly standalone: boolean;
  readonly style?: CSSProperties | undefined;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const automatic = useClientSettings((settings) => settings.loadExternalMediaAutomatically);
  const [revealed, setRevealed] = useState(false);
  const revealedRef = useRef<HTMLSpanElement>(null);

  if (automatic && !revealed) {
    return <ExternalMediaAllowedContext value>{props.children}</ExternalMediaAllowedContext>;
  }
  if (revealed) {
    return (
      <span ref={revealedRef} tabIndex={-1} className="outline-none">
        <ExternalMediaAllowedContext value>{props.children}</ExternalMediaAllowedContext>
      </span>
    );
  }

  // The placeholder can sit inside a Markdown link; no click on it may follow the link.
  const stayHere = (event: ReactMouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const reveal = (event: ReactMouseEvent) => {
    stayHere(event);
    flushSync(() => setRevealed(true));
    revealedRef.current?.focus({ preventScroll: true });
  };
  const alwaysLoad = (event: ReactMouseEvent) => {
    reveal(event);
    void updateClientSettings({ loadExternalMediaAutomatically: true });
  };

  const host = externalMediaHost(props.uri, document.baseURI);
  const label = [
    props.kind === "audio"
      ? gt("Audio from {host}", { host })
      : props.kind === "video"
        ? gt("Video from {host}", { host })
        : gt("Image from {host}", { host }),
    props.alt.trim(),
  ]
    .filter(Boolean)
    .join(" · ");
  const loadLabel =
    props.kind === "audio"
      ? gt("Load audio")
      : props.kind === "video"
        ? gt("Load video")
        : gt("Load image");
  const Icon = KIND_ICONS[props.kind];
  const framed = props.kind === "video" || (props.kind === "image" && props.standalone);

  return (
    <span
      role="group"
      aria-label={label}
      data-markdown-copy={props.copyMarkdown}
      data-thread-find-ignore
      className={cn(
        "border border-border/40 text-xs text-muted-foreground",
        framed
          ? "inline-flex! aspect-video w-full max-w-[min(100%,30rem)] flex-col items-center justify-center gap-2 rounded-lg bg-muted/60 p-3 text-center align-top"
          : "inline-flex! flex-wrap items-center gap-1.5 rounded-md bg-muted/40 px-2 py-1 align-middle",
      )}
      style={framed ? props.style : undefined}
      onClick={stayHere}
    >
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <Icon aria-hidden className="size-3.5 shrink-0" />
        <span className="min-w-0 break-all">{label}</span>
      </span>
      <span className="inline-flex flex-wrap items-center justify-center gap-1.5">
        <Button type="button" variant="outline" size="micro" onClick={reveal}>
          {loadLabel}
        </Button>
        <Button type="button" variant="ghost-muted" size="micro" onClick={alwaysLoad}>
          {gt("Always load external media")}
        </Button>
      </span>
    </span>
  );
}
