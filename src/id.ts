import { init } from '@paralleldrive/cuid2'

/**
 * Record ids are generated independently, with no coordination, by any number of
 * offline client devices plus the server. cuid2's default length (24) is already
 * strongly collision-resistant, but this plugin's whole premise is many uncoordinated
 * generators — a longer id buys a wider safety margin for comparatively little cost.
 */
export const createRecordId = init({ length: 32 })
