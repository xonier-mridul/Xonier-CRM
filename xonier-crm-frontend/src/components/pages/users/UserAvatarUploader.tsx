"use client";

import React, { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Camera, Loader2, Trash2, Upload } from "lucide-react";
import { toast } from "react-toastify";
import axios from "axios";
import type { RootState } from "@/src/store";
import { setAuthState } from "@/src/store/slices/authSlice";
import { AuthService, resolveAvatarUrl } from "@/src/services/auth.service";

interface UserAvatarUploaderProps {
  userId: string;
  initialAvatar?: string | null;
  firstName?: string;
  lastName?: string;
  variant?: "profile-header" | "form-row";
  statusOnline?: boolean;
  onChanged?: (newUrl: string | null) => void;
}

export default function UserAvatarUploader({
  userId,
  initialAvatar,
  firstName = "",
  lastName = "",
  variant = "profile-header",
  statusOnline = true,
  onChanged,
}: UserAvatarUploaderProps) {
  const dispatch = useDispatch();
  const auth = useSelector((state: RootState) => state.auth);
  const [avatarPath, setAvatarPath] = useState<string | null>(initialAvatar || null);
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setAvatarPath(initialAvatar || null);
  }, [initialAvatar]);

  const currentUserId = String(auth.user?.id || auth.user?._id || "");
  const isSelf = Boolean(currentUserId && currentUserId === String(userId));
  const isCompanyAdmin = auth.user?.userRole?.some((r) => r.code === "COMPANY_ADMIN");
  const canEdit = isSelf || Boolean(auth.isAdmin) || Boolean(isCompanyAdmin);

  const resolvedUrl = resolveAvatarUrl(avatarPath);
  const initials = `${firstName?.[0] || ""}${lastName?.[0] || ""}`.toUpperCase() || "U";

  const syncReduxIfSelf = (newPath: string | null) => {
    if (isSelf && auth.user) {
      dispatch(
        setAuthState({
          ...auth.user,
          profilePicture: newPath,
        } as typeof auth.user)
      );
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !userId) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file (JPG, PNG, WebP, or GIF)");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image must be 5 MB or smaller");
      return;
    }

    setUploading(true);
    try {
      const res = await AuthService.uploadAvatar(String(userId), file);
      const newPath: string | null = res.data?.data?.profilePicture ?? null;
      setAvatarPath(newPath);
      syncReduxIfSelf(newPath);
      onChanged?.(newPath);
      toast.success("Profile picture updated");
    } catch (err) {
      const msg = axios.isAxiosError(err)
        ? err.response?.data?.message || "Failed to upload photo"
        : "Failed to upload photo";
      toast.error(msg);
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const handleRemove = async () => {
    if (!userId || uploading) return;
    setUploading(true);
    try {
      await AuthService.deleteAvatar(String(userId));
      setAvatarPath(null);
      syncReduxIfSelf(null);
      onChanged?.(null);
      toast.success("Profile picture removed");
    } catch (err) {
      const msg = axios.isAxiosError(err)
        ? err.response?.data?.message || "Failed to remove photo"
        : "Failed to remove photo";
      toast.error(msg);
    } finally {
      setUploading(false);
    }
  };

  if (variant === "form-row") {
    return (
      <div className="col-span-1 md:col-span-2 flex flex-wrap items-center gap-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/50">
        <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl border-2 border-white bg-gradient-to-br from-cyan-600 to-teal-700 shadow-sm dark:border-slate-700">
          {resolvedUrl ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src={resolvedUrl} alt={`${firstName} ${lastName}`} className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-lg font-bold text-white">
              {initials}
            </span>
          )}
          {uploading && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-900/50">
              <Loader2 size={18} className="animate-spin text-white" />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Profile Picture</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Visible across CRM and Team Chat. JPG, PNG, WebP, or GIF up to 5 MB.
          </p>
          {canEdit && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <input
                ref={inputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={handleFileChange}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => inputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#01728e] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#015d73] disabled:opacity-50"
              >
                <Upload size={13} />
                {resolvedUrl ? "Change Photo" : "Upload Photo"}
              </button>
              {resolvedUrl && (
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => void handleRemove()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-red-600 transition hover:bg-red-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-red-950/40"
                >
                  <Trash2 size={13} />
                  Remove
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Profile header variant (on /users/[id])
  return (
    <div className="relative group">
      <div className="relative w-20 h-20 rounded-2xl border-4 border-white dark:border-gray-800 overflow-hidden bg-gradient-to-br from-cyan-600 to-teal-700 shadow-xl">
        {resolvedUrl ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={resolvedUrl}
            alt={`${firstName} ${lastName}`}
            className="h-full w-full object-cover"
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-2xl font-bold text-white">
            {initials}
          </span>
        )}
        {canEdit && (
          <>
            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="hidden"
              onChange={handleFileChange}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
              title={resolvedUrl ? "Change profile picture" : "Upload profile picture"}
              aria-label="Upload profile picture"
              className={`absolute inset-0 flex flex-col items-center justify-center gap-0.5 bg-slate-950/55 text-[10px] font-medium text-white transition ${
                uploading ? "opacity-100" : "opacity-0 group-hover:opacity-100"
              }`}
            >
              {uploading ? <Loader2 size={18} className="animate-spin" /> : <Camera size={18} />}
              <span>{uploading ? "Saving…" : "Photo"}</span>
            </button>
          </>
        )}
      </div>
      <div
        className={`absolute -bottom-1 -right-1 w-5 h-5 rounded-full border-2 border-white dark:border-gray-800 ${
          statusOnline ? "bg-emerald-500" : "bg-gray-400"
        }`}
      />
      {canEdit && resolvedUrl && !uploading && (
        <button
          type="button"
          onClick={() => void handleRemove()}
          title="Remove profile picture"
          aria-label="Remove profile picture"
          className="absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-slate-800/85 text-white opacity-0 shadow-sm transition hover:bg-red-600 group-hover:opacity-100"
        >
          <Trash2 size={10} />
        </button>
      )}
    </div>
  );
}
