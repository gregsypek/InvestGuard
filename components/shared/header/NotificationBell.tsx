"use client";

import {
	AlertOctagon,
	AlertTriangle,
	ArrowUpRight,
	Bell,
	CheckCheck,
	Info,
	Settings,
} from "lucide-react";
import React, {
	createContext,
	useContext,
	useEffect,
	useRef,
	useState,
	useTransition,
} from "react";
import {
	markAllNotificationsAsRead,
	markNotificationAsRead,
} from "@/lib/actions/alerts.actions";

import Link from "next/link";
import { cn } from "@/lib/utils";
import { useRouter } from "next/navigation";

export interface NotificationItem {
	id: string;
	severity: "INFO" | "WARNING" | "CRITICAL";
	category: string;
	title: string;
	message: string;
	actionUrl: string | null;
	isRead: boolean;
	createdAt: Date | string;
}

interface NotificationContextValue {
	notifications: NotificationItem[];
	isPending: boolean;
	markAsRead: (id: string) => void;
	markAllAsRead: () => void;
}

const NotificationContext = createContext<NotificationContextValue | null>(
	null,
);

export function NotificationProvider({
	initialNotifications,
	children,
}: {
	initialNotifications: NotificationItem[];
	children: React.ReactNode;
}) {
	const [notifications, setNotifications] =
		useState<NotificationItem[]>(initialNotifications);
	const [isPending, startTransition] = useTransition();

	// Sync local state when server layout revalidates
	useEffect(() => {
		setNotifications(initialNotifications);
	}, [initialNotifications]);

	const markAsRead = (id: string) => {
		setNotifications((prev) =>
			prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
		);

		startTransition(async () => {
			await markNotificationAsRead(id);
		});
	};

	const markAllAsRead = () => {
		setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));

		startTransition(async () => {
			await markAllNotificationsAsRead();
		});
	};

	return (
		<NotificationContext.Provider
			value={{ notifications, isPending, markAsRead, markAllAsRead }}
		>
			{children}
		</NotificationContext.Provider>
	);
}

interface NotificationBellProps {
	initialNotifications?: NotificationItem[];
	variant?: "default" | "dashboard";
}

function formatRelativeDate(dateInput: Date | string): string {
	const date = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
	const diffMs = Date.now() - date.getTime();
	const diffMinutes = Math.floor(diffMs / 60_000);

	if (diffMinutes < 1) return "przed chwilą";
	if (diffMinutes < 60) return `${diffMinutes} min temu`;

	const diffHours = Math.floor(diffMinutes / 60);
	if (diffHours < 24) return `${diffHours} godz. temu`;

	const diffDays = Math.floor(diffHours / 24);
	if (diffDays === 1) return "wczoraj";
	if (diffDays < 7) return `${diffDays} dni temu`;

	return date.toLocaleDateString("pl-PL", {
		day: "2-digit",
		month: "2-digit",
	});
}

export function NotificationBell({
	initialNotifications = [],
	variant = "default",
}: NotificationBellProps) {
	const router = useRouter();
	const sharedContext = useContext(NotificationContext);
	const [isOpen, setIsOpen] = useState(false);
	const [filter, setFilter] = useState<"all" | "unread">("all");
	const [localNotifications, setLocalNotifications] =
		useState<NotificationItem[]>(initialNotifications);
	const [localPending, startLocalTransition] = useTransition();
	const containerRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (!sharedContext) {
			setLocalNotifications(initialNotifications);
		}
	}, [initialNotifications, sharedContext]);

	// Close popover on outside click or Escape key
	useEffect(() => {
		if (!isOpen) return;

		const handleClickOutside = (event: MouseEvent) => {
			if (
				containerRef.current &&
				!containerRef.current.contains(event.target as Node)
			) {
				setIsOpen(false);
			}
		};

		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") setIsOpen(false);
		};

		document.addEventListener("mousedown", handleClickOutside);
		document.addEventListener("keydown", handleKeyDown);
		return () => {
			document.removeEventListener("mousedown", handleClickOutside);
			document.removeEventListener("keydown", handleKeyDown);
		};
	}, [isOpen]);

	const notifications = sharedContext
		? sharedContext.notifications
		: localNotifications;
	const isPending = sharedContext ? sharedContext.isPending : localPending;

	const unreadNotifications = notifications.filter((n) => !n.isRead);
	const unreadCount = unreadNotifications.length;
	const hasCritical = unreadNotifications.some(
		(n) => n.severity === "CRITICAL",
	);
	const hasWarning = unreadNotifications.some((n) => n.severity === "WARNING");

	const visibleNotifications =
		filter === "unread" ? unreadNotifications : notifications;

	const handleNotificationClick = (item: NotificationItem) => {
		if (!item.isRead) {
			if (sharedContext) {
				sharedContext.markAsRead(item.id);
			} else {
				setLocalNotifications((prev) =>
					prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n)),
				);
				startLocalTransition(async () => {
					await markNotificationAsRead(item.id);
				});
			}
		}

		setIsOpen(false);

		if (item.actionUrl) {
			router.push(item.actionUrl);
		}
	};

	const handleMarkAllRead = () => {
		if (unreadCount === 0) return;

		if (sharedContext) {
			sharedContext.markAllAsRead();
		} else {
			setLocalNotifications((prev) =>
				prev.map((n) => ({ ...n, isRead: true })),
			);
			startLocalTransition(async () => {
				await markAllNotificationsAsRead();
			});
		}
	};

	return (
		<div ref={containerRef} className="relative">
			<button
				type="button"
				onClick={() => setIsOpen((prev) => !prev)}
				aria-label="Powiadomienia portfelowe"
				aria-expanded={isOpen}
				className={cn(
					"relative flex items-center justify-center transition-all duration-300 cursor-pointer border",
					variant === "dashboard"
						? "p-2 sm:p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border-white/15 text-slate-300 hover:text-white shadow-sm"
						: "w-9 h-9 rounded-xl border-t-border-subtle bg-t-bg-base/60 hover:bg-t-hover text-t-text-secondary hover:text-t-text-primary",
					isOpen &&
						(variant === "dashboard"
							? "bg-white/15 border-white/30 text-white"
							: "border-theme-border bg-t-hover text-t-text-primary"),
				)}
			>
				<Bell className="w-4 h-4" />

				{unreadCount > 0 && (
					<span
						className={cn(
							"absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-black text-white flex items-center justify-center shadow-sm tabular-nums",
							hasCritical
								? "bg-rose-500"
								: hasWarning
									? "bg-amber-500"
									: "bg-theme-primary",
						)}
					>
						{unreadCount > 9 ? "9+" : unreadCount}
					</span>
				)}
			</button>

			{isOpen && (
				<div
					role="dialog"
					aria-label="Lista powiadomień"
					className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl bg-t-bg-panel border border-t-border shadow-2xl z-50 overflow-hidden text-left animate-in fade-in slide-in-from-top-2 duration-150"
				>
					{/* Popover Header */}
					<div className="flex items-center justify-between px-4 py-3 border-b border-t-border-subtle bg-t-bg-base/40">
						<div className="flex items-center gap-1.5">
							<button
								type="button"
								onClick={() => setFilter("all")}
								className={cn(
									"px-2 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer",
									filter === "all"
										? "bg-theme-soft text-theme-primary"
										: "text-t-text-tertiary hover:text-t-text-primary",
								)}
							>
								Wszystkie ({notifications.length})
							</button>
							<button
								type="button"
								onClick={() => setFilter("unread")}
								className={cn(
									"px-2 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer",
									filter === "unread"
										? "bg-theme-soft text-theme-primary"
										: "text-t-text-tertiary hover:text-t-text-primary",
								)}
							>
								Nowe ({unreadCount})
							</button>
						</div>

						<div className="flex items-center gap-2">
							{unreadCount > 0 && (
								<button
									type="button"
									disabled={isPending}
									onClick={handleMarkAllRead}
									className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-t-text-tertiary hover:text-theme-primary transition-colors cursor-pointer disabled:opacity-50"
								>
									<CheckCheck className="w-3.5 h-3.5" />
									<span>Oznacz</span>
								</button>
							)}

							<Link
								href="/profile?tab=alerts"
								onClick={() => setIsOpen(false)}
								title="Ustawienia powiadomień"
								aria-label="Ustawienia powiadomień"
								className="p-1 rounded-lg text-t-text-tertiary hover:text-theme-primary hover:bg-t-hover transition-colors"
							>
								<Settings className="w-3.5 h-3.5" />
							</Link>
						</div>
					</div>

					{/* Notifications List */}
					<div className="max-h-96 overflow-y-auto divide-y divide-t-border-subtle">
						{visibleNotifications.length === 0 ? (
							<div className="px-4 py-10 text-center space-y-1.5">
								<Bell className="w-6 h-6 text-t-text-tertiary/50 mx-auto" />
								<p className="text-xs font-bold text-t-text-secondary">
									{filter === "unread"
										? "Brak nieprzeczytanych alertów"
										: "Brak historii alertów"}
								</p>
								<p className="text-[11px] text-t-text-tertiary">
									Wszystkie portfele mieszczą się w założonych ramach.
								</p>
							</div>
						) : (
							visibleNotifications.map((item) => {
								const isCritical = item.severity === "CRITICAL";
								const isWarning = item.severity === "WARNING";

								return (
									<button
										key={item.id}
										type="button"
										onClick={() => handleNotificationClick(item)}
										className={cn(
											"w-full text-left px-4 py-3.5 hover:bg-t-hover transition-colors flex items-start gap-3 group cursor-pointer",
											item.isRead && "opacity-65",
										)}
									>
										<div
											className={cn(
												"mt-0.5 p-1.5 rounded-lg shrink-0 relative",
												isCritical
													? "bg-rose-500/10 text-rose-500"
													: isWarning
														? "bg-amber-500/10 text-amber-500"
														: "bg-blue-500/10 text-blue-500",
											)}
										>
											{isCritical ? (
												<AlertOctagon className="w-4 h-4" />
											) : isWarning ? (
												<AlertTriangle className="w-4 h-4" />
											) : (
												<Info className="w-4 h-4" />
											)}
											{!item.isRead && (
												<span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-theme-primary ring-2 ring-t-bg-panel" />
											)}
										</div>

										<div className="flex-1 min-w-0 space-y-1">
											<div className="flex items-start justify-between gap-2">
												<p className="text-xs font-bold text-t-text-primary leading-snug group-hover:text-theme-primary transition-colors">
													{item.title}
												</p>
												{item.actionUrl && (
													<ArrowUpRight className="w-3.5 h-3.5 text-t-text-tertiary group-hover:text-theme-primary shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
												)}
											</div>

											<p className="text-[11px] text-t-text-secondary leading-relaxed">
												{item.message}
											</p>

											<span className="block text-[10px] font-medium text-t-text-tertiary">
												{formatRelativeDate(item.createdAt)}
											</span>
										</div>
									</button>
								);
							})
						)}
					</div>
				</div>
			)}
		</div>
	);
}
