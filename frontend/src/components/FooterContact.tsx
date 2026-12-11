"use client";

import {
  GithubIcon,
  InstagramIcon,
  Linkedin01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Mail } from "lucide-react";
import FolderFloat, { type FolderFloatItem } from "@/components/FolderFloat";
import { createGmailComposeUrl } from "@/lib/gmail";

const contactItems: FolderFloatItem[] = [
  {
    label: "Instagram",
    value: "https://www.instagram.com/hemantmoral/",
    icon: <HugeiconsIcon icon={InstagramIcon} size={17} strokeWidth={2} />,
  },
  {
    label: "LinkedIn",
    value: "https://www.linkedin.com/in/hemantmoral/",
    icon: <HugeiconsIcon icon={Linkedin01Icon} size={17} strokeWidth={2} />,
  },
  {
    label: "GitHub",
    value: "https://github.com/hemantmoral",
    icon: <HugeiconsIcon icon={GithubIcon} size={17} strokeWidth={2} />,
  },
  {
    label: "Email",
    value: createGmailComposeUrl(),
    icon: <Mail size={17} strokeWidth={2} />,
  },
];

function openContact(value: string) {
  if (value.startsWith("https://mail.google.com/")) {
    window.location.assign(value);
    return;
  }

  window.open(value, "_blank", "noopener,noreferrer");
}

export default function FooterContact() {
  return (
    <FolderFloat
      items={contactItems}
      label="Contact"
      sublabel="Social links"
      trigger="hover"
      itemColor="var(--color-bg-secondary)"
      itemTextColor="var(--color-brand-primary)"
      spread={100}
      anchorOffsetX={-56}
      lift={44}
      tilt={5}
      openDuration={460}
      stagger={40}
      bounce={0.22}
      drift={0.25}
      onSelect={openContact}
    />
  );
}
