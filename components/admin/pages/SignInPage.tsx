"use client";

import AdminPageFrame from "../AdminPageFrame";
import SignInProvider from "../settings/SignInProvider";
import ForwardAuth from "../settings/ForwardAuth";

export default function SignInPage() {
  return (
    <AdminPageFrame page="sign-in" cards="two">
      <SignInProvider />
      <ForwardAuth />
    </AdminPageFrame>
  );
}
