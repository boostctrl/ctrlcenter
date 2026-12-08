---
title: Single sign-on
description: Sign in to CtrlCenter with Nextcloud, Authentik, Authelia, Pocket ID or your reverse proxy.
---

If your home lab already has one sign-in for everything, CtrlCenter can use it. Passwords keep working too. There are two ways:

- **[A "Sign in with…" button](#with-a-provider).** For any OpenID Connect provider: Nextcloud, Authentik, Authelia, Pocket ID and others.
- **[Through your reverse proxy](#through-your-reverse-proxy).** For a proxy that signs people in before they reach CtrlCenter.

## With a provider

1. In CtrlCenter, open **Admin → Sign-in methods** and find **Sign in with a provider**. Copy the **redirect address** it shows.
2. At your provider, add CtrlCenter as a client (some say "application") with that redirect address. [In Nextcloud](#in-nextcloud).
3. Back in CtrlCenter, fill in the **Issuer**, **Client ID** and **Client secret** your provider gave you, and press **Save**. Then press **Check the provider**.
4. Once it answers, turn on **Offer sign-in through the provider** and press **Save** again.
5. Each person signs in once with their password, opens **My account → Sign-in**, and connects their account. From then on the button signs them in.

Connecting is what ties the two accounts together. Having the same username doesn't, so nobody can take an account by picking its name.

To have signing out of CtrlCenter sign people out of the provider too, turn on **Signing out here also signs out of the provider**. Then add CtrlCenter's own address, such as `https://home.example.com/`, to the client at your provider as a **post-logout redirect URI**.

To let people in who have no account yet, turn on **Make an account for a new name**, and save. Then anyone your provider lets use this client can get in, as a member.

### In Nextcloud

1. Install **OIDC Identity Provider** from Nextcloud's app store.
2. In **Administration settings → OIDC**, add a client with the redirect address. Limit it to a group if only some people should use CtrlCenter.
3. In CtrlCenter, the **Issuer** is Nextcloud's own address.

Nextcloud doesn't say whether someone used two-factor, so a person who has it in CtrlCenter is asked for their code again. If your Nextcloud makes everyone use two-factor, turn on **The provider requires two-factor authentication** to stop that.

## Through your reverse proxy

For Authelia, Authentik, oauth2-proxy and others that sign people in and pass on who they are.

:::danger
Your proxy must set or remove the `Remote-User` and `Remote-Groups` headers on **every** request it passes on, including paths it lets through without signing in. If it passes on a visitor's own headers, anyone can sign in as anyone.
:::

1. In CtrlCenter, open **Admin → Sign-in methods** and find **Sign in through the reverse proxy**.
2. Under **Proxy addresses**, add your proxy's. The page shows the address it sees you coming from.
3. Add a **sign-out address**, such as Authelia's `/logout`, so signing out works.
4. Turn on **Sign in from the proxy's headers**, and press **Save**.

On nginx, `proxy_set_header Remote-User "";` removes a header. Put it, and one for `Remote-Groups`, in every location that reaches CtrlCenter without signing in.

## Groups

If your provider or proxy passes on groups, those on CtrlCenter's own list (**Admin → Accounts & groups**) count while the person is signed in. Share a board or an app with a group, and its people see it.
