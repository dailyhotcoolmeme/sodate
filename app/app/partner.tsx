import React, { useEffect, useState } from 'react'
import { Redirect } from 'expo-router'
import { openOutlink } from '@/lib/outlink'
import { PARTNER_PAGE_URL } from '@/lib/serviceLinks'

/** 이전 앱의 제휴문의 주소도 현재 공개 제휴 페이지로 연결한다. */
export default function PartnerRedirect() {
  const [opened, setOpened] = useState(false)
  useEffect(() => {
    let alive = true
    void openOutlink(PARTNER_PAGE_URL).finally(() => { if (alive) setOpened(true) })
    return () => { alive = false }
  }, [])
  return opened ? <Redirect href="/my" /> : null
}
