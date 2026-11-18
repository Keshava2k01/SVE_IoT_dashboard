import { sql } from '../db.js';
import type { Shift } from './window.js';

export async function loadShifts() {
  return (await sql`
    SELECT id, name, to_char(start_time, 'HH24:MI') AS start_time, to_char(end_time, 'HH24:MI') AS end_time, sort_order
    FROM shifts ORDER BY sort_order, start_time`) as unknown as Shift[];
}
