import {
  Bath,
  BedDouble,
  DoorOpen,
  Footprints,
  Home,
  Laptop,
  Sofa,
  Sparkles,
  Sun,
  Utensils,
} from 'lucide-react';

export function RoomIcon({ icon, className = 'w-4 h-4' }: { icon: string; className?: string }) {
  switch (icon) {
    case 'utensils':
      return <Utensils className={className} />;
    case 'sofa':
      return <Sofa className={className} />;
    case 'sun':
      return <Sun className={className} />;
    case 'door-open':
      return <DoorOpen className={className} />;
    case 'footprints':
      return <Footprints className={className} />;
    case 'laptop':
      return <Laptop className={className} />;
    case 'bed-double':
      return <BedDouble className={className} />;
    case 'bath':
      return <Bath className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    default:
      return <Home className={className} />;
  }
}
