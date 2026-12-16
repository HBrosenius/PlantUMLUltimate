/**
 * WebSocket close codes the collaboration worker sends and the web client reads. 1008 stays reserved for real access
 * problems (a read-only role writing); 4xxx codes are application codes.
 */
/** The room expired or its link was revoked. Permanent. */
export const CLOSE_ROOM_REVOKED = 4001;
/** The room credential is missing or wrong. Permanent. */
export const CLOSE_BAD_CREDENTIAL = 4003;
/** The room already has its maximum number of connections. Temporary: back off and reconnect. */
export const CLOSE_ROOM_FULL = 4029;
/** The connection sent more than its traffic budget allows. Temporary: back off and reconnect. */
export const CLOSE_RATE_LIMITED = 4008;
/** A viewer tried to write, or another access policy violation. Permanent. */
export const CLOSE_ACCESS_DENIED = 1008;
