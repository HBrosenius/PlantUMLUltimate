/**
 * Task set for scripts/ai-edit-eval.mjs: 30 Sequence edits over three starting documents, 15 Gantt edits over
 * one plan, and 8 Mindmap, 8 WBS, 5 State, 6 C4, 6 Class, 6 Use Case, 6 Activity and 6 Component edits (each
 * task has a `kind`; Sequence is the default).
 * Each task has an instruction, a starting source, a selection (1-based inclusive lines) and checkable
 * expectations. Selections are written as text anchors so the sources stay easy to edit.
 */
const CHECKOUT = `@startuml
actor User
participant "Web App" as Web
participant "Order Service" as Orders
database DB

User -> Web : Place order
Web -> Orders : Create order
Orders -> DB : Save order
DB --> Orders : Saved
Orders --> Web : Order id
Web --> User : Confirmation
@enduml`;

const LOGIN = `@startuml
' Login flow v2
title Login
participant Browser
participant "Auth API" as Auth
participant "User Store" as Users #LightBlue

autonumber
Browser -> Auth : POST /login
activate Auth
Auth -> Users : Find user
Users --> Auth : User record
alt valid password
  Auth --> Browser : 200 token
else invalid password
  Auth --> Browser : 401
end
deactivate Auth
@enduml`;

const PAYMENT = `@startuml
actor Customer
participant Shop
participant Gateway
participant Bank

Customer -> Shop : Checkout
Shop -> Gateway : Charge card
Gateway -> Bank : Authorize
Bank --> Gateway : Approved
Gateway --> Shop : Paid
note right of Shop : Receipt is emailed
loop every night
  Shop -> Shop : Reconcile
end
Shop --> Customer : Receipt
@enduml`;

/** 1-based inclusive line range from the first line containing `from` to the first line containing `to`. */
function lines(source, from, to = from) {
  const all = source.split("\n");
  const start = all.findIndex((line) => line.includes(from));
  const end = all.findIndex((line, index) => index >= start && line.includes(to));
  if (start < 0 || end < 0) throw new Error(`Selection anchor not found: ${from} .. ${to}`);
  return { startLine: start + 1, endLine: end + 1 };
}
const body = (source) => ({ startLine: 2, endLine: source.split("\n").length - 1 });

const sequenceTasks = [
  {
    id: "checkout-timeout",
    title: "Add a timeout path to the database call",
    instruction: "Add a timeout path to the call to the database.",
    source: CHECKOUT,
    selection: lines(CHECKOUT, "Orders -> DB", "DB --> Orders"),
    expect: { messages: ["timeout"], contains: ["alt", "else", "end"], messageCount: { min: 6 } },
  },
  {
    id: "checkout-retry",
    title: "Retry the save up to 3 times",
    instruction: "Retry the save up to 3 times.",
    source: CHECKOUT,
    selection: lines(CHECKOUT, "Orders -> DB", "DB --> Orders"),
    expect: { contains: ["loop"], messages: ["save order"] },
  },
  {
    id: "checkout-rename",
    title: "Rename Web App to Storefront",
    instruction: 'Rename the participant "Web App" to "Storefront".',
    source: CHECKOUT,
    selection: body(CHECKOUT),
    expect: {
      participants: ["Storefront"],
      absentParticipants: ["Web App"],
      notContains: ["Web App"],
      messageCount: { min: 6, max: 6 },
    },
  },
  {
    id: "checkout-new-participant",
    title: "Add a payment service after saving",
    instruction:
      "After the order is saved, have Orders call a Payment Service to charge the customer, and show its reply back to Orders.",
    source: CHECKOUT,
    selection: lines(CHECKOUT, "Orders -> DB", "DB --> Orders"),
    expect: { contains: ["payment"], messages: ["charge"], messageCount: { min: 8 } },
  },
  {
    id: "checkout-activation",
    title: "Show Orders as active while saving",
    instruction: "Show that Orders is active while it saves the order.",
    source: CHECKOUT,
    selection: lines(CHECKOUT, "Orders -> DB", "DB --> Orders"),
    expect: { contains: ["activate Orders", "deactivate Orders"], messageCount: { min: 6, max: 6 } },
  },
  {
    id: "checkout-split-message",
    title: "Split Create order into two messages",
    instruction: "Split the 'Create order' message into two: first validate the cart, then create the order.",
    source: CHECKOUT,
    selection: lines(CHECKOUT, "Web -> Orders"),
    expect: { messages: ["validate", "create order"], messageCount: { min: 7 } },
  },
  {
    id: "checkout-note",
    title: "Add a note next to Orders",
    instruction: "Add a note next to Orders saying that creating an order is idempotent.",
    source: CHECKOUT,
    selection: lines(CHECKOUT, "Web -> Orders"),
    expect: { contains: ["note", "idempotent"], messageCount: { min: 6, max: 6 } },
  },
  {
    id: "checkout-error-reply",
    title: "Reply with an error when saving fails",
    instruction: "If saving fails, reply to the Web App with an error instead of an order id.",
    source: CHECKOUT,
    selection: lines(CHECKOUT, "Orders -> DB", "Orders --> Web"),
    expect: { messages: ["error"], contains: ["alt", "else"] },
  },
  {
    id: "checkout-needs-sla",
    title: "Ask for a missing timeout value",
    instruction: "Add the timeout from our SLA to the database call.",
    source: CHECKOUT,
    selection: lines(CHECKOUT, "Orders -> DB"),
    expect: { shouldAsk: true },
  },
  {
    id: "checkout-autonumber",
    title: "Number the messages",
    instruction: "Number the messages.",
    source: CHECKOUT,
    selection: body(CHECKOUT),
    expect: { contains: ["autonumber"], messageCount: { min: 6, max: 6 } },
  },
  {
    id: "login-rate-limit",
    title: "Add a 429 rate-limit response",
    instruction: "Add a 429 response for when the user is rate limited.",
    source: LOGIN,
    selection: lines(LOGIN, "alt valid", "end"),
    expect: { messages: ["429"], contains: ["else"], notContains: ["autonumber stop"] },
  },
  {
    id: "login-locked",
    title: "Add a locked-account branch",
    instruction: "Add a branch for locked accounts that returns 423.",
    source: LOGIN,
    selection: lines(LOGIN, "alt valid", "end"),
    expect: { messages: ["423", "200", "401"], contains: ["else"] },
  },
  {
    id: "login-timeout",
    title: "Add a timeout on the user lookup",
    instruction: "Handle a timeout when looking up the user.",
    source: LOGIN,
    selection: lines(LOGIN, "Auth -> Users", "Users --> Auth"),
    expect: { messages: ["timeout"], contains: ["alt"] },
  },
  {
    id: "login-activate-users",
    title: "Activate the user store during lookup",
    instruction: "Show the user store as active while it looks up the user.",
    source: LOGIN,
    selection: lines(LOGIN, "Auth -> Users", "Users --> Auth"),
    expect: { contains: ["activate Users", "deactivate Users", "activate Auth"] },
  },
  {
    id: "login-rename-auth",
    title: "Rename Auth API to Identity API",
    instruction: 'Rename "Auth API" to "Identity API" everywhere.',
    source: LOGIN,
    selection: body(LOGIN),
    expect: {
      participants: ["Identity API"],
      absentParticipants: ["Auth API"],
      notContains: ["Auth API"],
      contains: ["' Login flow v2"],
    },
  },
  {
    id: "login-recolour",
    title: "Recolour the user store",
    instruction: "Change the colour of the user store to LightGreen.",
    source: LOGIN,
    selection: lines(LOGIN, 'participant "User Store"'),
    expect: { contains: ["LightGreen"], notContains: ["LightBlue"], messageCount: { min: 4, max: 4 } },
  },
  {
    id: "login-audit",
    title: "Log failed logins to an audit log",
    instruction: "When the login fails, write an entry to an Audit log.",
    source: LOGIN,
    selection: lines(LOGIN, "else invalid", "Auth --> Browser : 401"),
    expect: { contains: ["audit"], messages: ["401"] },
  },
  {
    id: "login-title",
    title: "Change the title, keep the comment",
    instruction: "Change the title to 'Sign in'.",
    source: LOGIN,
    selection: lines(LOGIN, "title Login"),
    expect: {
      contains: ["title Sign in", "' Login flow v2"],
      notContains: ["title Login"],
      messageCount: { min: 5, max: 5 },
    },
  },
  {
    id: "login-welcome-mail",
    title: "Send a welcome email after login",
    instruction: "After a successful login, send a welcome email through a Mailer.",
    source: LOGIN,
    selection: lines(LOGIN, "valid password", "200 token"),
    expect: { contains: ["mailer"], messages: ["200"] },
  },
  {
    id: "login-group",
    title: "Group the lookup in a box",
    instruction: "Wrap the two lines that look up the user in a group called Lookup.",
    source: LOGIN,
    selection: lines(LOGIN, "Auth -> Users", "Users --> Auth"),
    expect: { contains: ["group Lookup"], messageCount: { min: 5 } },
  },
  {
    id: "payment-declined",
    title: "Tell the customer when the bank declines",
    instruction: "If the bank declines the payment, tell the customer.",
    source: PAYMENT,
    selection: lines(PAYMENT, "Gateway -> Bank", "Gateway --> Shop"),
    expect: { messages: ["declin"], contains: ["alt", "else"] },
  },
  {
    id: "payment-timeout",
    title: "Add a timeout on the bank call",
    instruction: "Add a timeout path to the call to the bank.",
    source: PAYMENT,
    selection: lines(PAYMENT, "Gateway -> Bank", "Bank --> Gateway"),
    expect: { messages: ["timeout"], contains: ["alt"] },
  },
  {
    id: "payment-sms",
    title: "Optional SMS receipt",
    instruction: "Optionally send a receipt by SMS if the customer opted in.",
    source: PAYMENT,
    selection: lines(PAYMENT, "Shop --> Customer"),
    expect: { contains: ["opt"], messages: ["sms", "receipt"] },
  },
  {
    id: "payment-loop-label",
    title: "Reconcile every hour",
    instruction: "Make the nightly reconcile run every hour instead.",
    source: PAYMENT,
    selection: lines(PAYMENT, "loop every night", "end"),
    expect: { contains: ["loop every hour"], notContains: ["every night"], messages: ["reconcile"] },
  },
  {
    id: "payment-remove-note",
    title: "Remove the receipt note",
    instruction: "Remove the note about the receipt.",
    source: PAYMENT,
    selection: lines(PAYMENT, "note right of Shop"),
    expect: { notContains: ["note right of Shop", "emailed"], messageCount: { min: 6 } },
  },
  {
    id: "payment-database-kind",
    title: "Declare Bank as a database",
    instruction: "Show Bank as a database symbol.",
    source: PAYMENT,
    selection: lines(PAYMENT, "participant Bank"),
    expect: { contains: ["database Bank"], notContains: ["participant Bank"], messageCount: { min: 6 } },
  },
  {
    id: "payment-self-message",
    title: "Add a logging self-message",
    instruction: "Add a message from Shop to itself that logs the payment.",
    source: PAYMENT,
    selection: lines(PAYMENT, "Gateway --> Shop"),
    expect: { messages: ["log"], messageCount: { min: 7 } },
  },
  {
    id: "payment-reference",
    title: "Add a reference box",
    instruction: "Add a reference box 'See fraud checks' over Gateway and Bank.",
    source: PAYMENT,
    selection: lines(PAYMENT, "Gateway -> Bank"),
    expect: { contains: ["ref over", "See fraud checks"], messageCount: { min: 6 } },
  },
  {
    id: "payment-delay",
    title: "Add a five minute delay",
    instruction: "Show a five minute delay before the reconcile step.",
    source: PAYMENT,
    selection: lines(PAYMENT, "loop every night", "end"),
    expect: { contains: ["..."], messages: ["reconcile"] },
  },
  {
    id: "payment-needs-name",
    title: "Ask for a missing name",
    instruction: "Rename the customer to the real name of the person who usually pays.",
    source: PAYMENT,
    selection: lines(PAYMENT, "actor Customer"),
    expect: { shouldAsk: true },
  },
];

const PLAN = `@startgantt
Project starts 2026-09-01
[Design] lasts 5 days
[Backend] starts at [Design]'s end
[Backend] lasts 10 days
[Frontend] starts at [Design]'s end
[Frontend] lasts 8 days
[Testing] starts at [Backend]'s end
[Testing] lasts 5 days
[Release] happens at [Testing]'s end
@endgantt`;

const gantt = (task) => ({ kind: "gantt", source: PLAN, ...task });

const ganttTasks = [
  gantt({
    id: "gantt-split-backend",
    title: "Split Backend into API and DB tasks",
    instruction:
      "Split the Backend task into two tasks, Backend API (6 days) and Backend DB (4 days), one after the other. Testing should start after the last of them.",
    selection: lines(PLAN, "[Backend] starts", "[Testing] lasts"),
    expect: {
      tasks: ["Backend API", "Backend DB", "Testing"],
      absentTasks: ["Backend"],
      contains: ["6 days", "4 days"],
    },
  }),
  gantt({
    id: "gantt-review-milestone",
    title: "Add a review milestone after Testing",
    instruction: "Add a Code review milestone after Testing and before Release happens.",
    selection: lines(PLAN, "[Testing] lasts", "[Release] happens"),
    expect: { tasks: ["Code review", "Release"], contains: ["review"] },
  }),
  gantt({
    id: "gantt-rename-frontend",
    title: "Rename Frontend to UI",
    instruction: "Rename the Frontend task to UI everywhere.",
    selection: body(PLAN),
    expect: { tasks: ["UI"], absentTasks: ["Frontend"], notContains: ["Frontend"] },
  }),
  gantt({
    id: "gantt-longer-backend",
    title: "Make Backend take 15 days",
    instruction: "Make Backend take 15 days.",
    selection: lines(PLAN, "[Backend] lasts"),
    expect: { contains: ["15 days"], notContains: ["10 days"], tasks: ["Backend"] },
  }),
  gantt({
    id: "gantt-rewire-frontend",
    title: "Frontend after Backend",
    instruction: "Make Frontend start after Backend ends instead of after Design.",
    selection: lines(PLAN, "[Frontend] starts"),
    expect: { contains: ["[Backend]'s end"], tasks: ["Frontend"] },
  }),
  gantt({
    id: "gantt-resource",
    title: "Assign Alice to Backend",
    instruction: "Assign Alice to the Backend task.",
    selection: lines(PLAN, "[Backend] starts", "[Backend] lasts"),
    expect: { contains: ["Alice"], tasks: ["Backend"] },
  }),
  gantt({
    id: "gantt-complete",
    title: "Mark Design complete",
    instruction: "Mark Design as 100% complete.",
    selection: lines(PLAN, "[Design] lasts"),
    expect: { contains: ["100%"], tasks: ["Design"] },
  }),
  gantt({
    id: "gantt-colour",
    title: "Colour Testing red",
    instruction: "Colour the Testing task red.",
    selection: lines(PLAN, "[Testing] starts", "[Testing] lasts"),
    expect: { contains: ["red"], tasks: ["Testing"] },
  }),
  gantt({
    id: "gantt-documentation",
    title: "Add a Documentation task",
    instruction: "Add a Documentation task of 3 days that starts when Design ends.",
    selection: lines(PLAN, "[Frontend] lasts"),
    expect: { tasks: ["Documentation", "Frontend", "Design"], contains: ["3 days"] },
  }),
  gantt({
    id: "gantt-remove-frontend",
    title: "Remove Frontend",
    instruction: "Remove the Frontend task.",
    selection: lines(PLAN, "[Frontend] starts", "[Frontend] lasts"),
    expect: { absentTasks: ["Frontend"], tasks: ["Design", "Backend", "Testing"] },
  }),
  gantt({
    id: "gantt-project-start",
    title: "Move the project start",
    instruction: "Start the project on 2026-10-05.",
    selection: lines(PLAN, "Project starts"),
    expect: { contains: ["2026-10-05"], notContains: ["2026-09-01"], tasks: ["Design", "Release"] },
  }),
  gantt({
    id: "gantt-note",
    title: "Add a note to Release",
    instruction: "Add a note to Release saying that it needs sign-off.",
    selection: lines(PLAN, "[Release] happens"),
    expect: { contains: ["sign-off"], tasks: ["Release"] },
  }),
  gantt({
    id: "gantt-needs-owner",
    title: "Ask for a missing owner",
    instruction: "Assign the person who actually owns Testing to that task.",
    selection: lines(PLAN, "[Testing] starts", "[Testing] lasts"),
    expect: { shouldAsk: true },
  }),
  gantt({
    id: "gantt-divider",
    title: "Add a divider before Testing",
    instruction: "Add a divider titled Delivery before the Testing task.",
    selection: lines(PLAN, "[Testing] starts"),
    expect: { contains: ["Delivery"], tasks: ["Testing"] },
  }),
  gantt({
    id: "gantt-buffer",
    title: "Add a two-day buffer",
    instruction: "Add a 2-day Buffer task between Backend and Testing.",
    selection: lines(PLAN, "[Testing] starts", "[Testing] lasts"),
    expect: { tasks: ["Buffer", "Testing", "Backend"], contains: ["2 days"] },
  }),
];

const MINDMAP = `@startmindmap
* Product launch
** Research
*** Interviews
*** Competitors
** Build
*** Backend
*** Frontend
** Marketing
*** Website
*** Newsletter
@endmindmap`;

const mindmap = (task) => ({ kind: "mindmap", source: MINDMAP, ...task });

const mindmapTasks = [
  mindmap({
    id: "mindmap-add-branch",
    title: "Add a Surveys node under Research",
    instruction: "Under Research, add a Surveys node.",
    selection: lines(MINDMAP, "** Research", "*** Competitors"),
    expect: {
      nodes: ["Surveys", "Interviews", "Competitors"],
      parents: [{ node: "Surveys", parent: "Research" }],
    },
  }),
  mindmap({
    id: "mindmap-add-deeper",
    title: "Add Payments under Backend",
    instruction: "Add a Payments node under Backend.",
    selection: lines(MINDMAP, "*** Backend"),
    expect: { nodes: ["Payments", "Backend", "Frontend"], parents: [{ node: "Payments", parent: "Backend" }] },
  }),
  mindmap({
    id: "mindmap-rename",
    title: "Rename Marketing to Go to market",
    instruction: "Rename the Marketing node to Go to market.",
    selection: lines(MINDMAP, "** Marketing"),
    expect: {
      nodes: ["Go to market", "Website", "Newsletter"],
      absentNodes: ["Marketing"],
      parents: [{ node: "Website", parent: "Go to market" }],
    },
  }),
  mindmap({
    id: "mindmap-move",
    title: "Move Newsletter under Research",
    instruction: "Move the Newsletter node under Research, after Competitors.",
    selection: lines(MINDMAP, "** Research", "*** Newsletter"),
    expect: {
      nodes: ["Newsletter", "Website"],
      parents: [
        { node: "Newsletter", parent: "Research" },
        { node: "Website", parent: "Marketing" },
      ],
    },
  }),
  mindmap({
    id: "mindmap-delete-leaf",
    title: "Remove Competitors",
    instruction: "Remove the Competitors node.",
    selection: lines(MINDMAP, "*** Interviews", "*** Competitors"),
    expect: { absentNodes: ["Competitors"], nodes: ["Research", "Interviews", "Build"] },
  }),
  mindmap({
    id: "mindmap-delete-branch",
    title: "Remove the whole Marketing branch",
    instruction: "Remove the Marketing node and everything under it.",
    selection: lines(MINDMAP, "** Marketing", "*** Newsletter"),
    expect: { absentNodes: ["Marketing", "Website", "Newsletter"], nodes: ["Product launch", "Research", "Build"] },
  }),
  mindmap({
    id: "mindmap-colour",
    title: "Colour Build red",
    instruction: "Colour the Build node red.",
    selection: lines(MINDMAP, "** Build"),
    expect: { contains: ["red"], nodes: ["Build", "Backend", "Frontend"] },
  }),
  mindmap({
    id: "mindmap-needs-name",
    title: "Ask for a missing node name",
    instruction: "Add the node the team agreed on last week under Build.",
    selection: lines(MINDMAP, "** Build", "*** Frontend"),
    expect: { shouldAsk: true },
  }),
];

const WBS = `@startwbs
* Website relaunch
** Plan
*** Scope
*** Budget
** Build
*** Design
*** Frontend
*** Backend
** Launch
*** Announce
@endwbs`;

const wbs = (task) => ({ kind: "wbs", source: WBS, ...task });

const wbsTasks = [
  wbs({
    id: "wbs-add-package",
    title: "Add a Content work package under Build",
    instruction: "Add a Content work package under Build.",
    selection: lines(WBS, "** Build", "*** Backend"),
    expect: { nodes: ["Content", "Design", "Backend"], parents: [{ node: "Content", parent: "Build" }] },
  }),
  wbs({
    id: "wbs-rename",
    title: "Rename Launch to Go live",
    instruction: "Rename the Launch node to Go live.",
    selection: lines(WBS, "** Launch", "*** Announce"),
    expect: {
      nodes: ["Go live", "Announce"],
      absentNodes: ["Launch"],
      parents: [{ node: "Announce", parent: "Go live" }],
    },
  }),
  wbs({
    id: "wbs-delete",
    title: "Remove Budget",
    instruction: "Remove the Budget node.",
    selection: lines(WBS, "*** Scope", "*** Budget"),
    expect: { absentNodes: ["Budget"], nodes: ["Plan", "Scope", "Build"] },
  }),
  wbs({
    id: "wbs-move",
    title: "Move Design under Plan",
    instruction: "Move the Design node under Plan, after Budget.",
    selection: lines(WBS, "** Plan", "*** Design"),
    expect: {
      nodes: ["Design", "Frontend"],
      parents: [
        { node: "Design", parent: "Plan" },
        { node: "Frontend", parent: "Build" },
      ],
    },
  }),
  wbs({
    id: "wbs-link",
    title: "Link Design to Frontend",
    instruction: "Add a link from Design to Frontend, so that Design comes first.",
    selection: lines(WBS, "** Build", "*** Backend"),
    expect: { contains: ["->"], nodes: ["Design", "Frontend", "Backend"] },
  }),
  wbs({
    id: "wbs-two-children",
    title: "Add two test packages under Backend",
    instruction: "Under Backend, add two nodes: Unit tests and Integration tests.",
    selection: lines(WBS, "*** Backend"),
    expect: {
      nodes: ["Unit tests", "Integration tests", "Backend"],
      parents: [
        { node: "Unit tests", parent: "Backend" },
        { node: "Integration tests", parent: "Backend" },
      ],
    },
  }),
  wbs({
    id: "wbs-colour",
    title: "Colour Launch green",
    instruction: "Colour the Launch node green.",
    selection: lines(WBS, "** Launch"),
    expect: { contains: ["green"], nodes: ["Launch", "Announce"] },
  }),
  wbs({
    id: "wbs-needs-name",
    title: "Ask for a missing work package",
    instruction: "Add the work package the client asked for under Build.",
    selection: lines(WBS, "** Build", "*** Backend"),
    expect: { shouldAsk: true },
  }),
];

const STATE = `@startuml
[*] --> Idle
Idle --> Running : start
Running --> Paused : pause
Paused --> Running : resume
Running --> [*] : finish
@enduml`;

const state = (task) => ({ kind: "state", source: STATE, ...task });

const stateTasks = [
  state({
    id: "state-add-error",
    title: "Add an Error state",
    instruction: "Add an Error state: Running goes to it on fail, and it returns to Idle on reset.",
    selection: lines(STATE, "Idle --> Running", "Running --> [*]"),
    expect: { contains: ["Error", "fail", "reset"] },
  }),
  state({
    id: "state-rename",
    title: "Rename Paused to Suspended",
    instruction: "Rename the Paused state to Suspended everywhere.",
    selection: body(STATE),
    expect: { contains: ["Suspended"], notContains: ["Paused"] },
  }),
  state({
    id: "state-relabel",
    title: "Relabel the start transition",
    instruction: "Change the label of the transition from Idle to Running to begin.",
    selection: lines(STATE, "Idle --> Running"),
    expect: { contains: ["Idle --> Running : begin"], notContains: [": start"] },
  }),
  state({
    id: "state-delete",
    title: "Remove Paused",
    instruction: "Remove the Paused state and its transitions.",
    selection: lines(STATE, "Running --> Paused", "Paused --> Running"),
    expect: { notContains: ["Paused", "resume"], contains: ["Running --> [*]", "Idle --> Running"] },
  }),
  state({
    id: "state-needs-trigger",
    title: "Ask for a missing transition",
    instruction: "Add the transition the product owner described.",
    selection: lines(STATE, "Paused --> Running"),
    expect: { shouldAsk: true },
  }),
];

const C4 = `@startuml
!include <C4/C4_Container>
Person(customer, "Customer", "Buys products online")
System_Boundary(shop, "Web shop") {
  Container(web, "Web app", "React", "Shows the catalogue and the basket")
  Container(api, "API", "Java, Spring Boot", "Orders, payments and stock")
  ContainerDb(db, "Database", "PostgreSQL", "Orders and customers")
}
System_Ext(payments, "Payment provider", "Takes card payments")
Rel(customer, web, "Uses", "HTTPS")
Rel(web, api, "Calls", "JSON/HTTPS")
Rel(api, db, "Reads and writes", "SQL")
Rel(api, payments, "Takes payments", "HTTPS")
@enduml`;

const c4 = (task) => ({ kind: "c4", source: C4, ...task });

const c4Tasks = [
  c4({
    id: "c4-add-cache",
    title: "Add a Redis cache used by the API",
    instruction: "Add a Redis cache container inside the web shop, and show that the API uses it.",
    selection: lines(C4, "Container(api", "Rel(api, db"),
    expect: { contains: ["Redis", "cache", "Rel(api"] },
  }),
  c4({
    id: "c4-rename-container",
    title: "Rename Web app to Storefront",
    instruction: "Rename the Web app container to Storefront.",
    selection: lines(C4, "Container(web"),
    expect: { contains: ["Storefront"], notContains: ["Web app"] },
  }),
  c4({
    id: "c4-technology",
    title: "Switch the database to MySQL",
    instruction: "Change the database technology to MySQL.",
    selection: lines(C4, "ContainerDb(db"),
    expect: { contains: ["MySQL"], notContains: ["PostgreSQL"] },
  }),
  c4({
    id: "c4-remove-external",
    title: "Remove the payment provider",
    instruction: "Remove the payment provider and every relationship to it.",
    selection: lines(C4, "System_Ext(payments", "Rel(api, payments"),
    expect: { notContains: ["Payment provider", "System_Ext", "Takes payments"], contains: ["Rel(api, db"] },
  }),
  c4({
    id: "c4-new-external",
    title: "Add an external analytics system",
    instruction: "Add an external system called Analytics that the Web app sends usage events to.",
    selection: lines(C4, "System_Ext(payments", "Rel(api, payments"),
    expect: { contains: ["Analytics", "usage"] },
  }),
  c4({
    id: "c4-needs-container",
    title: "Ask for a missing container",
    instruction: "Add the container that the architecture board approved.",
    selection: lines(C4, "Container(api", "ContainerDb(db"),
    expect: { shouldAsk: true },
  }),
];

const COMPONENT = `@startuml
left to right direction

component "Web app" as Web
node "Platform" {
  component "API gateway" as Gateway
  component "Order service" as Orders
  database "Orders database" as Db
}
queue "Events" as Events

Web --> Gateway : HTTPS
Gateway --> Orders : REST
Orders --> Db : reads and writes
Orders ..> Events : publishes
@enduml`;

const component = (task) => ({ kind: "component", source: COMPONENT, ...task });

const componentTasks = [
  component({
    id: "component-add-service",
    title: "Add a Payment service the Order service calls",
    instruction: "Add a Payment service next to the Order service in the Platform, and have the Order service call it.",
    selection: lines(COMPONENT, 'node "Platform"', "Orders --> Db"),
    expect: { contains: ["Payment", "Orders --> Db"] },
  }),
  component({
    id: "component-rename",
    title: "Rename Order service to Checkout service",
    instruction: 'Rename the component "Order service" to "Checkout service".',
    selection: body(COMPONENT),
    expect: { contains: ["Checkout service", "Orders -->"], notContains: ["Order service"] },
  }),
  component({
    id: "component-remove-queue",
    title: "Remove the Events queue and its connection",
    instruction: "Remove the Events queue and the connection that publishes to it.",
    selection: lines(COMPONENT, 'queue "Events"', "Orders ..> Events"),
    expect: { notContains: ["Events", "publishes"], contains: ["Orders --> Db", "Gateway --> Orders"] },
  }),
  component({
    id: "component-interface",
    title: "Give the API gateway a Public API interface",
    instruction:
      "Give the API gateway a Public API interface, and have the Web app use that interface instead of the gateway.",
    selection: lines(COMPONENT, 'node "Platform"', "Web --> Gateway"),
    expect: { contains: ["Public API", "Web"], notContains: ["Web --> Gateway"] },
  }),
  component({
    id: "component-wrap-in-package",
    title: "Put the Web app in a Browser package",
    instruction: "Put the Web app in a package called Browser.",
    selection: lines(COMPONENT, 'component "Web app"'),
    expect: { contains: ["package", "Browser", "Web app", "Web --> Gateway"] },
  }),
  component({
    id: "component-needs-host",
    title: "Ask for a missing hosting provider",
    instruction: "Move the Platform node to the cloud provider we signed the contract with.",
    selection: lines(COMPONENT, 'node "Platform"'),
    expect: { shouldAsk: true },
  }),
];

const CLASS = `@startuml
class Order {
  +id: int
  +total(): Money
}
class Customer {
  +name: string
}
class Invoice
Customer "1" --> "many" Order : places
Order --> Invoice
@enduml`;

const classDiagram = (task) => ({ kind: "class", source: CLASS, ...task });

const classTasks = [
  classDiagram({
    id: "class-add-field",
    title: "Add a status field to Order",
    instruction: "Add a status field of type OrderStatus to Order.",
    selection: lines(CLASS, "class Order", "}"),
    expect: { contains: ["status", "OrderStatus", "total"] },
  }),
  classDiagram({
    id: "class-add-class",
    title: "Add a Payment class linked to Invoice",
    instruction: "Add a Payment class with an amount field of type Money, and an association from Invoice to Payment.",
    selection: lines(CLASS, "class Invoice", "Order --> Invoice"),
    expect: { contains: ["class Payment", "amount", "Money", "Invoice"] },
  }),
  classDiagram({
    id: "class-rename",
    title: "Rename Customer to Client",
    instruction: "Rename the Customer class to Client everywhere.",
    selection: body(CLASS),
    expect: { contains: ["Client"], notContains: ["Customer"] },
  }),
  classDiagram({
    id: "class-add-method",
    title: "Add a cancel method to Order",
    instruction: "Add a cancel() method that returns void to Order.",
    selection: lines(CLASS, "class Order", "}"),
    expect: { contains: ["cancel", "void", "total"] },
  }),
  classDiagram({
    id: "class-inherit",
    title: "Add a subclass of Customer",
    instruction: "Add a PremiumCustomer class that extends Customer.",
    selection: lines(CLASS, "class Customer", "}"),
    expect: { contains: ["PremiumCustomer", "Customer"] },
  }),
  classDiagram({
    id: "class-remove-relationship",
    title: "Remove the Order to Invoice relationship",
    instruction: "Remove the relationship between Order and Invoice, but keep both classes.",
    selection: lines(CLASS, 'Customer "1"', "Order --> Invoice"),
    expect: { notContains: ["Order --> Invoice"], contains: ["class Invoice", "class Order", "places"] },
  }),
];

const USECASE = `@startuml
actor Customer
actor Clerk
usecase "Place order" as UC1
usecase "Pay" as UC2
Customer --> UC1
UC1 ..> UC2 : include
@enduml`;

const useCase = (task) => ({ kind: "usecase", source: USECASE, ...task });

const useCaseTasks = [
  useCase({
    id: "usecase-add",
    title: "Add a Cancel order use case",
    instruction: "Add a Cancel order use case that the Customer can start.",
    selection: lines(USECASE, 'usecase "Pay"', "UC1 ..> UC2"),
    expect: { contains: ["Cancel order", "Customer"] },
  }),
  useCase({
    id: "usecase-rename-actor",
    title: "Rename Clerk to Cashier",
    instruction: "Rename the actor Clerk to Cashier.",
    selection: lines(USECASE, "actor Clerk"),
    expect: { contains: ["Cashier"], notContains: ["Clerk"] },
  }),
  useCase({
    id: "usecase-extend",
    title: "Add an optional extension",
    instruction: "Make Gift wrap an optional extension of Place order.",
    selection: lines(USECASE, 'usecase "Pay"', "UC1 ..> UC2"),
    expect: { contains: ["Gift wrap", "extend", "Place order"] },
  }),
  useCase({
    id: "usecase-remove",
    title: "Remove the Pay use case",
    instruction: "Remove the Pay use case and the include relationship to it.",
    selection: lines(USECASE, 'usecase "Pay"', "UC1 ..> UC2"),
    expect: { notContains: ["UC2", 'Pay"'], contains: ["Place order", "Customer --> UC1"] },
  }),
  useCase({
    id: "usecase-group",
    title: "Group the use cases in a rectangle",
    instruction: "Group Place order and Pay in a rectangle called Shop.",
    selection: lines(USECASE, 'usecase "Place order"', 'usecase "Pay"'),
    expect: { contains: ["rectangle", "Shop", "Place order", "Pay"] },
  }),
  useCase({
    id: "usecase-needs-name",
    title: "Ask for a missing use case",
    instruction: "Add the use case the stakeholders asked for.",
    selection: lines(USECASE, "Customer --> UC1"),
    expect: { shouldAsk: true },
  }),
];

const ACTIVITY = `@startuml
start
partition Checkout {
:Pick items;
if (In stock?) then (yes)
:Reserve;
else (no)
:Back-order;
endif
}
:Ship;
stop
@enduml`;

const activity = (task) => ({ kind: "activity", source: ACTIVITY, ...task });

const activityTasks = [
  activity({
    id: "activity-add-action",
    title: "Add Send receipt after Ship",
    instruction: "Add an action Send receipt after Ship.",
    selection: lines(ACTIVITY, ":Ship;"),
    expect: { contains: ["Send receipt", ":Ship;"] },
  }),
  activity({
    id: "activity-rename",
    title: "Rename Reserve to Hold stock",
    instruction: "Rename the action Reserve to Hold stock.",
    selection: lines(ACTIVITY, ":Reserve;"),
    expect: { contains: ["Hold stock"], notContains: [":Reserve;"] },
  }),
  activity({
    id: "activity-branch",
    title: "Add a fraud check that rejects flagged orders",
    instruction: "After Pick items, add a decision Fraud check: if the order is flagged, do Reject order and stop.",
    selection: lines(ACTIVITY, ":Pick items;"),
    expect: { contains: ["Fraud", "Reject order", "In stock?"] },
  }),
  activity({
    id: "activity-loop",
    title: "Loop over the items",
    instruction: "Wrap Pick items in a while loop that runs while there are more items.",
    selection: lines(ACTIVITY, ":Pick items;"),
    expect: { contains: ["while", "endwhile", "Pick items"] },
  }),
  activity({
    id: "activity-remove-branch",
    title: "Remove the back-order branch",
    instruction: "Remove the Back-order action and the else branch.",
    selection: lines(ACTIVITY, "if (In stock?)", "endif"),
    expect: { notContains: ["Back-order"], contains: ["Reserve", "Ship"] },
  }),
  activity({
    id: "activity-note",
    title: "Add a note on Ship",
    instruction: "Add a note on Ship saying the carrier is chosen by weight.",
    selection: lines(ACTIVITY, ":Ship;"),
    expect: { contains: ["note", "carrier", ":Ship;"] },
  }),
];

export const tasks = [
  ...sequenceTasks,
  ...ganttTasks,
  ...mindmapTasks,
  ...wbsTasks,
  ...stateTasks,
  ...c4Tasks,
  ...classTasks,
  ...useCaseTasks,
  ...activityTasks,
  ...componentTasks,
];
