import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import sensitiveFixtures from "../../../../tests/fixtures/sensitive-redaction-cases.json";
import { EventDetailPanel } from "../components/timeline/EventDetailPanel";
import { EventTimeline } from "../components/timeline/EventTimeline";
import { ToastProvider } from "../components/ui/Toast";
import type { EventOut } from "../types/api";

const BASE_EVENTS: EventOut[] = [
  {
    id: "e1",
    project_id: "p1",
    session_id: "s1",
    batch_id: null,
    client_event_id: "evt_00000001",
    sequence_no: 1,
    event_type: "page.view",
    payload_version: 1,
    occurred_at: "2026-12-29T10:00:00.000Z",
    server_received_at: "2026-12-29T10:00:00.100Z",
    timestamp_estimated: false,
    route: "/checkout",
    data_json: { route: "/checkout" },
  },
  {
    id: "e3",
    project_id: "p1",
    session_id: "s1",
    batch_id: null,
    client_event_id: "evt_00000003",
    sequence_no: 3, // gap at #2!
    event_type: "console.error",
    payload_version: 1,
    occurred_at: "2026-12-29T10:00:05.000Z",
    server_received_at: "2026-12-29T10:00:05.100Z",
    timestamp_estimated: true,
    route: "/checkout",
    data_json: {
      error_type: "TypeError",
      message: sensitiveFixtures.xss_payloads[0],
      redacted: true,
    },
  },
  {
    id: "e4",
    project_id: "p1",
    session_id: "s1",
    batch_id: null,
    client_event_id: "evt_00000004",
    sequence_no: 4,
    event_type: "future.unknown_event",
    payload_version: 1,
    occurred_at: "2026-12-29T10:00:06.000Z",
    server_received_at: "2026-12-29T10:00:06.100Z",
    timestamp_estimated: false,
    route: "/checkout",
    data_json: { raw: "safe" },
  },
];

function Harness({ events = BASE_EVENTS }: { events?: EventOut[] }) {
  const [selected, setSelected] = useState<EventOut | null>(events[0] ?? null);
  const [order, setOrder] = useState<"sequence" | "occurred_at">("sequence");
  return (
    <ToastProvider>
      <EventTimeline
        events={events}
        sessionStartedAt="2026-12-29T10:00:00.000Z"
        sequenceGaps={{ missing_count: 1, missing_sample: [2] }}
        selectedEventId={selected?.id ?? null}
        order={order}
        onOrderChange={setOrder}
        onSelectEvent={setSelected}
      />
      <EventDetailPanel event={selected} sessionStartedAt="2026-12-29T10:00:00.000Z" />
    </ToastProvider>
  );
}

describe("EventTimeline & EventDetailPanel", () => {
  it("renders gaps, estimated badge, unknown event safely, and jumps to error", () => {
    render(<Harness />);
    expect(screen.getByText(/Sequence gap detected.*#2/)).toBeInTheDocument();
    expect(screen.getByText("EST")).toBeInTheDocument();
    expect(screen.getByText("UNKNOWN")).toBeInTheDocument();

    // Jump to error selects console.error with XSS payload rendered strictly as inert text
    fireEvent.click(screen.getByRole("button", { name: /Jump to error/i }));
    expect(screen.getByText("Redacted")).toBeInTheDocument();
    expect(screen.getByText("Estimated timestamp")).toBeInTheDocument();
    expect(document.querySelectorAll("img").length).toBe(0);
    expect(document.querySelectorAll("script").length).toBe(0);
  });

  it("filters events by type and supports keyboard arrow navigation", () => {
    const onSelect = vi.fn();
    render(
      <ToastProvider>
        <EventTimeline
          events={BASE_EVENTS}
          sessionStartedAt="2026-12-29T10:00:00.000Z"
          sequenceGaps={{ missing_count: 1, missing_sample: [2] }}
          selectedEventId="e1"
          order="sequence"
          onOrderChange={() => undefined}
          onSelectEvent={onSelect}
        />
      </ToastProvider>,
    );

    const firstRow = screen.getByRole("button", { name: /#1/ });
    fireEvent.keyDown(firstRow, { key: "ArrowDown" });
    expect(onSelect).toHaveBeenCalledWith(BASE_EVENTS[1]);

    fireEvent.click(screen.getByRole("tab", { name: "Errors" }));
    expect(screen.queryByRole("button", { name: /#1/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /#3/ })).toBeInTheDocument();
  });

  it("shows empty state cleanly when session has zero events", () => {
    render(<Harness events={[]} />);
    expect(screen.getByText("No matching events")).toBeInTheDocument();
  });
});
