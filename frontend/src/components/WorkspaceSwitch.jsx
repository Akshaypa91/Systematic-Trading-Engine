import { CandlestickChart, BriefcaseBusiness } from 'lucide-react';

export default function WorkspaceSwitch({investor,onChange}) {
  return <div role="group" className="desk-switch" aria-label="Dashboard view">
    <button type="button" aria-pressed={!investor} onClick={()=>onChange(false)}>
      <CandlestickChart size={16}/>Markets
    </button>
    <button type="button" aria-pressed={investor} onClick={()=>onChange(true)}>
      <BriefcaseBusiness size={16}/>Portfolio
    </button>
  </div>;
}
