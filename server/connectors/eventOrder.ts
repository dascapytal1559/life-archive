// What a module's `apply` throws when one of its connector's events refers to another that no earlier event of the
// import announced (friend map's message in a conversation, the AI usage module's turn in a session): an order of its
// own kinds, which is the module's to hold, not the contract's. The core's host gives it no meaning of its own: like
// anything an `apply` throws, it fails the import, leaving the module's database as it was (connectors/host.ts). It is
// here only so that the modules that throw it share one name through the SDK.

/** A problem with how a connector's events refer to each other, such as one naming another that no earlier event announced. */
export class EventOrderError extends Error {}
