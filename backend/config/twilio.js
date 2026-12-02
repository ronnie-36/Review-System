import twilio from "twilio";
import config from "./env.js";

let client;

// Created on first use so a missing/placeholder Twilio config doesn't crash startup.
export function getTwilio() {
  if (!client) {
    client = twilio(config.TWILIO_ACCOUNT_SID, config.TWILIO_AUTH_TOKEN);
  }
  return client;
}
