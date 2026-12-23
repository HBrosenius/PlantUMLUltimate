export type ViewMode = "code" | "split" | "diagram" | "stage";
export type Theme = "light" | "dark" | "system";
export type RenderStatus = "idle" | "rendering" | "error";
export type { DiagramKind } from "@plantuml-studio/review-core";

export interface RenderRequest {
  requestId: number;
  source: string;
}

export interface RenderResult {
  source?: string;
  documentId?: string;
  requestId: number;
  svg?: string | undefined;
  durationMs: number;
  error?: string | undefined;
}

/**
 * ISO date `offset` calendar days from `today`, moved forward to Monday when it lands on a weekend (the Gantt
 * sources here close Saturday and Sunday). Local calendar fields for today, then UTC arithmetic to avoid DST shifts.
 */
export function workingDayFromToday(today: Date, offset: number): string {
  const date = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() + offset));
  const weekday = date.getUTCDay();
  if (weekday === 6 || weekday === 0) date.setUTCDate(date.getUTCDate() + (weekday === 6 ? 2 : 1));
  return date.toISOString().slice(0, 10);
}

export function createDefaultGanttSource(today = new Date()): string {
  const dateAt = (offset: number) => workingDayFromToday(today, offset);
  return `@startgantt

Project starts ${dateAt(-7)}
saturday are closed
sunday are closed
today is colored in #AAF

[Architecture] on {Alice} starts ${dateAt(-7)}
[Architecture] lasts 4 days

[Backend] on {Bob} starts at [Architecture]'s end
[Backend] lasts 8 days

[Frontend] on {Alice} starts at [Architecture]'s end
[Frontend] lasts 10 days

[Testing] on {Bob} starts at [Backend]'s end
[Testing] starts at [Frontend]'s end
[Testing] lasts 5 days

[Release] happens at [Testing]'s end

@endgantt`;
}

export const DEFAULT_SOURCE = createDefaultGanttSource();

export const DEFAULT_SEQUENCE_SOURCE = `@startuml
participant User
participant System

User -> System: Request
System --> User: Response
@enduml`;

export const DEFAULT_USECASE_SOURCE = `@startuml
left to right direction

actor Customer

rectangle "Ordering system" {
  usecase "Browse products" as Browse
  usecase "Place order" as Order
  usecase "Process payment" as Payment
}

Customer --> Browse
Customer --> Order
Order ..> Payment : <<include>>

@enduml`;

export const DEFAULT_CLASS_SOURCE = `@startuml
skinparam classAttributeIconSize 0

package "Ordering" {
  class Order {
    -id: UUID
    +submit(): void
  }
  class OrderLine {
    +quantity: int
  }
  interface OrderRepository {
    +save(order: Order): void
  }
}

Order "1" *-- "many" OrderLine
OrderRepository ..> Order : persists
@enduml`;

export const DEFAULT_COMPONENT_SOURCE = `@startuml
left to right direction

package "Ordering system" {
  component "Web application" as Web
  component "Order service" as Orders
  database "Order database" as Database
  queue "Order events" as Events
}

Web --> Orders : HTTPS
Orders --> Database : reads and writes
Orders ..> Events : publishes
@enduml`;

export const DEFAULT_ACTIVITY_SOURCE = `@startuml
start

partition "Order processing" {
  :Receive order;
  if (Payment valid?) then (yes)
    :Reserve stock;
    fork
      :Create shipment;
    fork again
      :Send confirmation;
    end fork
  else (no)
    :Request new payment details;
  endif
}

stop
@enduml`;

export const DEFAULT_KANBAN_SOURCE = `@startwbs
* Website relaunch <<kanban>>
** To do
*** Write the start page
*** Choose photos <<high>>
** Doing (max 3)
*** Build the page <<blocked>>
** Done
*** Pick a name <<done>>
@endwbs
`;

export const DEFAULT_WBS_SOURCE = `@startwbs
* Website redesign
** Discovery
*** Stakeholder interviews
*** Content inventory
** Design
*** Information architecture
*** Visual design
** Delivery
*** Frontend implementation
*** Quality assurance
@endwbs`;

export const DEFAULT_MINDMAP_SOURCE = `@startmindmap
* Product launch
** Plan
*** Goals
*** Budget
** Build
*** Prototype
*** Test
-- Marketing
--- Announcement
--- Social media
-- Sales
--- Pricing
@endmindmap`;

export const DEFAULT_STATE_SOURCE = `@startuml
[*] --> Idle
Idle --> Working : start
Working --> Idle : cancel
Working --> [*] : done
@enduml`;
