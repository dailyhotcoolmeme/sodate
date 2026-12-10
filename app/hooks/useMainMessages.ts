import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { supabase } from '@/lib/supabase'
import { getBlockedAuthors } from '@/lib/boardIdentity'
import type { BoardPostWithTag } from './useBoard'

const COLUMNS = 'id,nickname,avatar_id,title,content,content_below,image_urls,link_urls,tag_id,upvotes,downvotes,comment_count,content_hidden,owner_token,is_notice,created_at'

/** Same public posts and moderation rules; no separate copy or synthetic content. */
export function useMainMessages() {
  const [posts, setPosts] = useState<BoardPostWithTag[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const sequence = useRef(0), pinnedId = useRef<string | undefined>(undefined)
  const refetch = useCallback(async (postedId?: string) => {
    if (postedId) pinnedId.current = postedId
    const request = ++sequence.current
    setLoading(true)
    try {
      const publicPosts = () => supabase.from('board_posts').select(COLUMNS)
        .eq('post_kind', 'post').eq('is_active', true).eq('is_notice', false).eq('content_hidden', false)
      const [recent, pinned, blocked] = await Promise.all([
        publicPosts().order('created_at', { ascending: false }).limit(20),
        pinnedId.current ? publicPosts().eq('id', pinnedId.current).maybeSingle() : Promise.resolve({ data: null, error: null }),
        getBlockedAuthors(),
      ])
      if (request !== sequence.current) return
      if (recent.error || pinned.error) throw new Error('read failed')
      const blockedKeys = new Set(blocked.map(author => author.key)), seen = new Set<string>()
      const rows = [pinned.data, ...(recent.data ?? [])].filter(Boolean) as unknown as BoardPostWithTag[]
      setPosts(rows.filter(post => {
        if (blockedKeys.has(post.owner_token) || seen.has(post.id)) return false
        seen.add(post.id); return true
      }).slice(0, 10))
      setError(false)
    } catch { if (request === sequence.current) setError(true) }
    finally { if (request === sequence.current) setLoading(false) }
  }, [])
  useFocusEffect(useCallback(() => { void refetch() }, [refetch]))
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void refetch() })
    return () => { sequence.current++; listener.remove() }
  }, [refetch])
  return { posts, loading, error, refetch }
}
