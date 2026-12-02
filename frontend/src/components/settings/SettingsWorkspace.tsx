'use client'

import { useState } from 'react'
import { CalendarRange, ShieldCheck } from 'lucide-react'
import { AgendasSettingsManager } from '@/components/settings/AgendasSettingsManager'
import { RetentionSettingsCard } from '@/components/settings/RetentionSettingsCard'
import { cn } from '@/components/shared/utils'
import { PageHeader } from '@/components/ui/PageHeader'

type SettingsSection = 'agendas' | 'privacidade'

const sections = [
  {
    id: 'agendas' as const,
    label: 'Agendas',
    description: 'Especialidade, prontuário e horários',
    icon: CalendarRange,
  },
  {
    id: 'privacidade' as const,
    label: 'Privacidade e retenção',
    description: 'Retenção e bloqueio legal',
    icon: ShieldCheck,
  },
]

export function SettingsWorkspace() {
  const [activeSection, setActiveSection] = useState<SettingsSection>('agendas')

  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-6 lg:px-8 lg:py-8">
      <PageHeader
        eyebrow="Conta e consultório"
        title="Configurações"
        description="Agendas de atendimento, prontuário usado em cada uma e regras de privacidade dos registros."
        actions={
          <nav
            className="flex gap-1 overflow-x-auto rounded-xl bg-sidebar-raised p-1"
            role="tablist"
            aria-label="Seções das configurações"
          >
            {sections.map((section) => {
              const Icon = section.icon
              const selected = activeSection === section.id

              return (
                <button
                  key={section.id}
                  type="button"
                  role="tab"
                  id={`settings-tab-${section.id}`}
                  aria-selected={selected}
                  aria-controls={`settings-panel-${section.id}`}
                  onClick={() => setActiveSection(section.id)}
                  title={section.description}
                  className={cn(
                    'flex min-h-9 shrink-0 items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors',
                    selected ? 'bg-surface text-ink' : 'text-sidebar-muted hover:text-white'
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {section.label}
                </button>
              )
            })}
          </nav>
        }
      />

      <div>
        <div
          id="settings-panel-agendas"
          role="tabpanel"
          aria-labelledby="settings-tab-agendas"
          hidden={activeSection !== 'agendas'}
        >
          <AgendasSettingsManager />
        </div>

        <div
          id="settings-panel-privacidade"
          role="tabpanel"
          aria-labelledby="settings-tab-privacidade"
          hidden={activeSection !== 'privacidade'}
        >
          <RetentionSettingsCard />
        </div>
      </div>
    </div>
  )
}
