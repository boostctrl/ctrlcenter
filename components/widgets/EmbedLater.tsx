"use client";

import dynamic from "next/dynamic";

// An embed card's code, sent with a board that has one: most have none, and
// every page's visitors were sent it.
export default dynamic(() => import("./EmbedWidget"));
