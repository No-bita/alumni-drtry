/** The 23 IITs and 21 IIMs offered on the access-request form (names as members know them). */
export const IIT_NAMES: readonly string[] = [
  "IIT Bombay", "IIT Delhi", "IIT Madras", "IIT Kanpur", "IIT Kharagpur", "IIT Roorkee",
  "IIT Guwahati", "IIT Hyderabad", "IIT Gandhinagar", "IIT Bhubaneswar", "IIT Indore",
  "IIT Jodhpur", "IIT Patna", "IIT Ropar", "IIT Mandi", "IIT (BHU) Varanasi", "IIT Jammu",
  "IIT Palakkad", "IIT Tirupati", "IIT Goa", "IIT Bhilai", "IIT Dharwad", "IIT (ISM) Dhanbad"
];

export const IIM_NAMES: readonly string[] = [
  "IIM Ahmedabad", "IIM Bangalore", "IIM Calcutta", "IIM Indore", "IIM Kozhikode",
  "IIM Lucknow", "IIM Kashipur", "IIM Raipur", "IIM Ranchi", "IIM Rohtak", "IIM Shillong",
  "IIM Tiruchirappalli", "IIM Udaipur", "IIM Amritsar", "IIM Bodh Gaya", "IIM Jammu",
  "IIM Nagpur", "IIM Sambalpur", "IIM Sirmaur", "IIM Visakhapatnam",
  "IIM Mumbai (formerly NITIE)"
];

export const ACCESS_REQUEST_INSTITUTES: ReadonlySet<string> = new Set([...IIT_NAMES, ...IIM_NAMES]);
