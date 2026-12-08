// ─────────────────────────────────────────────────────────────────────────────
// Core types for the BEACH STREET SURF CLUB booking system.
// One product only: the 1 Day Surf Course, booked per person, with two daily
// time slots. Every participant gives gender, age, weight and swim ability.
// ─────────────────────────────────────────────────────────────────────────────

export interface Course {
  id: string;
  name: string;
  /** Adult price per person, in Rs (age kids_age_limit and older) */
  price: number;
  /** Kids lesson price per child, in Rs (younger than kids_age_limit) */
  kids_price: number;
  kids_age_limit: number;
  is_active: boolean;
}

export type Gender = "male" | "female";

export interface Participant {
  gender: Gender;
  age: number;
  /** Body weight in kg — used to pick the right board size */
  weight_kg: number;
  swimmer: boolean;
}

/** waitlist = the day was full when booked: no guaranteed spot, nothing to pay yet. */
export type ReservationStatus = "pending" | "confirmed" | "cancelled" | "waitlist";

export interface Reservation {
  id: string;
  order_ref: string;
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  course_date: string; // YYYY-MM-DD
  course_time: string; // one of TIME_SLOTS
  course_name: string;
  price_per_person: number;
  participants: Participant[];
  number_of_people: number;
  subtotal: number;
  /** Group discount (10% when 3+ people) */
  discount: number;
  total_price: number;
  special_requests: string | null;
  /** Room number at Beach Street; null = not staying there. */
  staying_room: string | null;
  /** When the booker ticked the liability waiver, and which version they saw */
  waiver_accepted_at: string;
  waiver_version: string;
  status: ReservationStatus;
  created_at: string;
  updated_at: string;
}

/** Admin → edit a booking. */
export interface UpdateBookingRequest {
  customer: { name: string; phone: string; email?: string };
  course_date: string;
  course_time: string;
  participants: Participant[];
  special_requests?: string;
  staying_room?: string | null;
  /** Email the customer the updated booking. */
  notify_customer?: boolean;
}

export interface Settings {
  /** Max students per day (single instructor) */
  max_students_per_day: number;
}

export interface CreateBookingRequest {
  customer: { name: string; phone: string; email?: string };
  course_date: string;
  course_time: string;
  participants: Participant[];
  special_requests?: string;
  /** Room number at Beach Street; null/empty = not staying there. */
  staying_room?: string | null;
  waiver_accepted: boolean;
  waiver_version: string;
}
