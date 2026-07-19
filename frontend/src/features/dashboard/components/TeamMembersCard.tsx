import { motion } from 'framer-motion';
import type { TeamMember } from '../types';

const containerVariants = {
    hidden: { opacity: 0, y: 16 },
    show: { opacity: 1, y: 0, transition: { staggerChildren: 0.05, delayChildren: 0.1 } },
};
const rowVariants = { hidden: { opacity: 0, x: 8 }, show: { opacity: 1, x: 0 } };

const initialsOf = (name: string) =>
    name
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase())
        .join('');

function TeamMembersCard({ team }: { team: TeamMember[] }) {
    return (
        <motion.div variants={containerVariants} className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <p className="text-sm font-semibold text-foreground">Team Members</p>
            <p className="text-xs text-muted-foreground">Everyone with access to Lemas Management</p>

            <ul className="mt-4 space-y-3">
                {team.map((member) => (
                    <motion.li key={member._id} variants={rowVariants} className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-foreground">
                                {initialsOf(member.name) || '?'}
                            </span>
                            <div className="min-w-0">
                                <p className="truncate text-sm font-medium text-foreground">{member.name}</p>
                                <p className="truncate text-xs text-muted-foreground">{member.email}</p>
                            </div>
                        </div>
                        <span
                            className={[
                                'shrink-0 rounded-full px-2 py-0.5 text-xs font-medium capitalize',
                                member.role === 'admin' ? 'bg-accent text-accent-foreground' : 'bg-muted text-muted-foreground',
                            ].join(' ')}
                        >
                            {member.role}
                        </span>
                    </motion.li>
                ))}
                {team.length === 0 && <p className="text-sm text-muted-foreground">No team members yet.</p>}
            </ul>
        </motion.div>
    );
}

export default TeamMembersCard;
