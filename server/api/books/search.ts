/**
 * 카카오 책 검색 API 프록시
 *
 * CORS 문제를 해결하고 REST API 키를 안전하게 보호하기 위한 서버 사이드 API
 */

type KakaoBook = {
  title?: string
  contents?: string
  isbn?: string
  datetime?: string
  authors?: string[]
  publisher?: string
  thumbnail?: string
}

type KakaoBookSearchResponse = {
  meta?: {
    total_count?: number
    pageable_count?: number
    is_end?: boolean
  }
  documents?: KakaoBook[]
}

const stripHtml = (value: string | undefined) => (value || '').replace(/<[^>]*>/g, '')

const getIsbn = (value: string | undefined) => {
  const identifiers = (value || '').split(/\s+/).filter(Boolean)
  return identifiers.find(identifier => /^\d{13}$/.test(identifier))
    || identifiers.find(identifier => /^\d{10}$/.test(identifier))
    || ''
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig()
  const query = getQuery(event)

  const searchQuery = query.query as string
  const requestedStart = Number.parseInt(query.start as string, 10) || 1
  const start = Math.max(1, requestedStart)
  const page = Math.floor((start - 1) / 20) + 1

  if (!searchQuery || searchQuery.trim().length === 0) {
    throw createError({
      statusCode: 400,
      message: '검색어를 입력해주세요.'
    })
  }

  // 카카오 REST API 키 확인
  const restApiKey = config.kakaoRestApiKey

  if (!restApiKey) {
    console.error('[Kakao Book API] Missing KAKAO_REST_API_KEY')
    throw createError({
      statusCode: 500,
      message: '책 검색 API 설정이 올바르지 않습니다.'
    })
  }

  try {
    const response = await $fetch<KakaoBookSearchResponse>('https://dapi.kakao.com/v3/search/book', {
      method: 'GET',
      params: {
        query: searchQuery.trim(),
        size: 20,
        page,
        sort: 'accuracy'
      },
      headers: {
        Authorization: `KakaoAK ${restApiKey}`
      }
    })

    // 응답 데이터 변환
    const books = (response.documents || [])
      .map((item) => {
        const isbn = getIsbn(item.isbn)

        // ISBN 유효성 검사 (10자리 또는 13자리 숫자)
        if (!isbn) {
          console.warn('[Kakao Book API] Invalid ISBN, skipping book')
          return null
        }

        return {
          isbn,
          title: stripHtml(item.title),
          author: (item.authors || []).join(', '),
          publisher: item.publisher || '',
          cover: item.thumbnail || '',
          description: stripHtml(item.contents),
          pubdate: item.datetime || ''
        }
      })
      .filter((book): book is NonNullable<typeof book> => book !== null)

    return {
      success: true,
      books,
      total: response.meta?.pageable_count || response.meta?.total_count || 0
    }

  } catch (error: any) {
    console.error('[Kakao Book API] Error:', error.data?.errorType || error.statusCode || error.message)

    // 카카오 API 에러 처리
    if (error.statusCode === 400) {
      throw createError({
        statusCode: 400,
        message: '잘못된 검색어입니다.'
      })
    }

    if (error.statusCode === 401 || error.statusCode === 403) {
      throw createError({
        statusCode: 500,
        message: '책 검색 API 인증에 실패했습니다. 카카오 REST API 키를 확인해주세요.'
      })
    }

    throw createError({
      statusCode: 500,
      message: '책 검색 중 오류가 발생했습니다.'
    })
  }
})
