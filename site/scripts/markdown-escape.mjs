// Words as Markdown that reads as those words.
export const marked = (text) => text.replace(/([\\`*_[\]<>|])/g, "\\$1");
