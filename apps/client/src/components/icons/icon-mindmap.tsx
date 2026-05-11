import { rem } from "@mantine/core";

interface Props {
  size?: number | string;
}

function IconMindmap({ size }: Props) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ width: rem(size), height: rem(size) }}
    >
      <circle cx="12" cy="2" r="1.5" />
      <circle cx="6" cy="10" r="1.5" />
      <circle cx="18" cy="10" r="1.5" />
      <circle cx="2" cy="18" r="1.5" />
      <circle cx="10" cy="18" r="1.5" />
      <circle cx="14" cy="18" r="1.5" />
      <circle cx="22" cy="18" r="1.5" />
      <line x1="11" y1="3.5" x2="7" y2="8.5" />
      <line x1="13" y1="3.5" x2="17" y2="8.5" />
      <line x1="5" y1="11.5" x2="3" y2="16.5" />
      <line x1="7" y1="11.5" x2="9" y2="16.5" />
      <line x1="17" y1="11.5" x2="15" y2="16.5" />
      <line x1="19" y1="11.5" x2="21" y2="16.5" />
    </svg>
  );
}

export default IconMindmap;
