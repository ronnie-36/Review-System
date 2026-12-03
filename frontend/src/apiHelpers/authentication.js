// The session cookie is httpOnly (not readable from JS), so ask the backend who is signed in.
// Returns the user's profile ({ id, firstName, lastName, email, phone, hasPhone }) or null.
export const checkLogin = async () => {
  const url = process.env.REACT_APP_BACKEND_URL + "auth/check";
  try {
    const response = await fetch(url, { method: "GET", credentials: "include" });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
};

export const loginWithGoogle = async () => {
  const url = process.env.REACT_APP_BACKEND_URL + "auth/google";
  window.open(url, "_self");
};

export const sendOTPMobile = async (mobile) => {
  const url = process.env.REACT_APP_BACKEND_URL + "auth/phone";
  const data = { phone: mobile };
  const options = {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  };
  let returnValue;
  await fetch(url, options)
    .then((response) => response.json())
    .then((response) => {
      returnValue = response;
      return response;
    })
    .catch((err) => {
      returnValue = { status: "error", message: { ...err } };
      console.log(err); //TODO : Something for errors
    });

  return returnValue;
};

export const verifyMobileOTP = async (mobile, otp, id) => {
  const url = process.env.REACT_APP_BACKEND_URL + "auth/phone/verifyOTP";
  const data = { phone: mobile, otp: otp, user: id };

  const options = {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  };
  let returnValue;
  await fetch(url, options)
    .then((response) => response.json())
    .then((response) => {
      returnValue = response;
    })
    .catch((err) => {
      returnValue = { status: "error", message: { ...err } };
      console.log(err); //TODO : Something for errors
    });
  return returnValue;
};

export const logout = async () => {
  const url = process.env.REACT_APP_BACKEND_URL + "auth/logout";
  const options = {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  };

  return await fetch(url, options)
    .then((response) => response.json())
    .catch(() => ({ status: "error" }));
};
