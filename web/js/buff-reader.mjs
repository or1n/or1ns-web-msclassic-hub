// Maple Watch reader (the page script): split into br-core, br-record, br-match, br-match2, br-digits, br-ui and br-events;
// each imports the one before it, so they run in the original order. The last one is imported here.
import "./br-events.mjs";
