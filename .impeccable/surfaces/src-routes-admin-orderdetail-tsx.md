---
version: 1
slug: "src-routes-admin-orderdetail-tsx"
primary_target: "src/routes/admin/OrderDetail.tsx"
related_targets: ["src/components/admin/OrderRounds.tsx"]
---

## Scope

The full-page order detail (`/admin/orders/:orderId`). Operate mode inside the established admin brasserie world, pushed further (user asked for a bolder look on this page). Used equally by floor staff mid-service (tablet/laptop: move dishes, add a round, take payment) and managers after service (what happened, who paid, reprint an invoice). Covers dine-in table, floor spot, quick sale, pick up, delivery (address, courier, cash), pending accept, kitchen progress, unpaid, split shares, paid, cancelled, late alerts, failed prints.

User pain to fix: status said four times, dishes listed twice (rounds + bill), next step lost in a cluster of buttons, money hard to follow, flat stack of rounded boxes.

## Direction contract

THESIS: The order as its kitchen sees it: each KOT/BOT is a paper slip clipped to a brass rail, the bill is one length of till roll beside them. Status is said once, in the command strip; dishes live only on their slips, each with its line price (the tape carries no itemisation); every total, payment and what is due lives on the tape. Refuses the stacked-card dashboard (pill + bars + duplicated lists).
OWN-WORLD: Board-dark ground; brass rail with clips; slips in docket tokens with dashed perforations and a torn foot; slip state as a slightly-turned rubber stamp; receipt tape narrow, Space Mono for every figure, torn top and foot, payments printed onto it as till lines, each with its own print action; PAID / VOID stamp. Fraunces for the place name and the due figure. The one next move is the largest control and the page's one solid flame button; while a new round is open, "Send to kitchen" takes that role and the move steps back to its status tint.
STORY: Staff read place + one status sentence, press the one next move, work dishes on their slips, add a round as a new unsent slip at the head of the rail, take payment from the foot of the tape. Managers read the stage line's times, the stamped payments, and print any invoice from its own line.
FIRST VIEWPORT: Command strip full width: place name ~56px Fraunces, then one line of reference · kind · seat · placed time, a status sentence with any late alert, a labelled stage line with times where the order records one, and on the right the next move (large) + Add dishes + a More menu (prints) + Cancel. Below: guest/delivery band, then the rail of slips (left) and the receipt tape (right, 340px, sticky). No separate history: times live on the stage line and the PAID stamp.
FORM: Ticket rail, position 7 of 7 on the ranked list, dealt as lead; seed key c919de46.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

Signature interaction: a new round appears as a dashed "not sent" slip at the head of the rail; Send to kitchen clips it onto the rail (slip drops and settles). Stamps land with a small press when a slip's state or the bill's paid state changes.
