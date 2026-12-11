const contactEmail = "moral.hemant06@gmail.com";

interface GmailComposeOptions {
  subject?: string;
  body?: string;
}

export function createGmailComposeUrl({
  subject,
  body,
}: GmailComposeOptions = {}) {
  const params = new URLSearchParams({
    view: "cm",
    fs: "1",
    to: contactEmail,
  });

  if (subject) params.set("su", subject);
  if (body) params.set("body", body);

  return `https://mail.google.com/mail/?${params.toString()}`;
}
